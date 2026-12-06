"""Prepare CMIP6 annual warming grids for the D3 explorer.

Requires numpy, pandas, xarray, gcsfs, zarr, and cftime.
Run with --cache-dir pointing to a scratch directory outside the published data.
Native grid bounds define first-order conservative spherical remapping.
Also exports each model separately at 5° so the page can show model spread.
"""

from __future__ import annotations

import argparse
import hashlib
import json
from pathlib import Path
import urllib.request

import gcsfs
import numpy as np
import pandas as pd
import xarray as xr

CATALOG = "https://storage.googleapis.com/cmip6/cmip6-zarr-consolidated-stores.csv"
MODELS = {"CESM2": "r10i1p1f1", "CanESM5": "r1i1p1f1", "MIROC6": "r1i1p1f1"}
SCENARIOS = ["ssp126", "ssp245", "ssp585"]
LAT_EDGES = np.arange(-90, 90.01, 2.5)
LON_EDGES = np.arange(-180, 180.01, 2.5)
CITIES = [
    ("Murmansk, Russia", "Murmansk", 68.97, 33.07),
    ("London, UK", "London", 51.51, -0.13),
    ("New York, USA", "New York", 40.71, -74.01),
    ("San Diego, USA", "San Diego", 32.72, -117.16),
    ("Singapore", "Singapore", 1.35, 103.82),
    ("Sydney, Australia", "Sydney", -33.87, 151.21),
]


def overlap_weights(source_bounds, target_edges, latitude=False):
    """Fraction of each target interval covered by each source interval."""
    bounds = np.sort(np.asarray(source_bounds, dtype=float), axis=1)
    target = np.column_stack([target_edges[:-1], target_edges[1:]])
    if latitude:
        bounds = np.sin(np.deg2rad(np.clip(bounds, -90, 90)))
        target = np.sin(np.deg2rad(target))
    weights = np.zeros((len(target), len(bounds)))
    for shift in ([0] if latitude else [-360, 0, 360]):
        lower = np.maximum(target[:, None, 0], bounds[None, :, 0] + shift)
        upper = np.minimum(target[:, None, 1], bounds[None, :, 1] + shift)
        weights += np.maximum(0, upper - lower)
    weights /= (target[:, 1] - target[:, 0])[:, None]
    if not np.allclose(weights.sum(axis=1), 1, atol=1e-6):
        raise ValueError("Source bounds do not completely cover the target grid")
    return weights


def annual_temperature(dataset, first, last):
    selected = dataset.tas.sel(time=slice(str(first), str(last)))
    years = selected.time.dt.year.values
    months = selected.time.dt.month.values
    if not np.array_equal(
        years, np.repeat(np.arange(first, last + 1), 12)
    ) or not np.array_equal(months, np.tile(np.arange(1, 13), last - first + 1)):
        raise ValueError("Expected exactly twelve consecutive months per year")
    days = selected.time.dt.days_in_month.values.reshape(-1, 12)
    values = (
        selected.load()
        .values.astype(np.float64)
        .reshape(-1, 12, len(dataset.lat), len(dataset.lon))
    )
    if not np.isfinite(values).all() or np.any(np.abs(values) > 1000):
        raise ValueError("Invalid or missing monthly temperature")
    return np.einsum(
        "ymij,ym->yij", values, days / days.sum(axis=1, keepdims=True), optimize=True
    )


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--cache-dir", required=True, type=Path)
    parser.add_argument(
        "--output-dir", type=Path, default=Path(__file__).parent / "data"
    )
    args = parser.parse_args()
    args.cache_dir.mkdir(parents=True, exist_ok=True)
    args.output_dir.mkdir(parents=True, exist_ok=True)
    catalog_path = args.cache_dir / "catalog.csv"
    if not catalog_path.exists():
        urllib.request.urlretrieve(CATALOG, catalog_path)
    catalog = pd.read_csv(catalog_path)
    fs = gcsfs.GCSFileSystem(token="anon")
    sources = []
    checks = []
    ensemble = {scenario: np.zeros((86, 72, 144)) for scenario in SCENARIOS}
    per_model = {scenario: {} for scenario in SCENARIOS}
    land_fraction = np.zeros((72, 144))
    target_area = (
        np.diff(np.sin(np.deg2rad(LAT_EDGES)))[:, None]
        * np.deg2rad(np.diff(LON_EDGES))[None, :]
    )

    def open_source(row):
        sources.append(
            {
                "model": row.source_id,
                "experiment": row.experiment_id,
                "member": row.member_id,
                "variable": row.variable_id,
                "grid": row.grid_label,
                "store": row.zstore,
            }
        )
        return xr.open_zarr(
            fs.get_mapper(row.zstore.rstrip("/")), consolidated=True, chunks=None
        )

    for model, member in MODELS.items():
        records = catalog[
            (catalog.source_id == model)
            & (catalog.member_id == member)
            & (catalog.variable_id == "tas")
            & (catalog.table_id == "Amon")
            & (catalog.grid_label == "gn")
        ]
        print(f"{model}: baseline", flush=True)
        historical_row = (
            records[records.experiment_id == "historical"]
            .sort_values("version")
            .iloc[-1]
        )
        historical = open_source(historical_row)
        lat_bounds = historical[historical.lat.attrs["bounds"]].values
        lon_bounds = historical[historical.lon.attrs["bounds"]].values
        lat_weights = overlap_weights(lat_bounds, LAT_EDGES, latitude=True)
        lon_weights = overlap_weights(lon_bounds, LON_EDGES)
        native_area = (
            np.diff(np.sin(np.deg2rad(lat_bounds)), axis=1)
            * np.deg2rad(np.diff(lon_bounds, axis=1)).T
        )
        cache_base = args.cache_dir / f"{model}-baseline.npy"
        if cache_base.exists():
            baseline = np.load(cache_base)
        else:
            baseline = annual_temperature(historical, 1995, 2014).mean(axis=0)
            np.save(cache_base, baseline)
        for scenario in SCENARIOS:
            print(f"{model}: {scenario}", flush=True)
            row = (
                records[records.experiment_id == scenario]
                .sort_values("version")
                .iloc[-1]
            )
            future = open_source(row)
            if not np.array_equal(
                future.lat.values, historical.lat.values
            ) or not np.array_equal(future.lon.values, historical.lon.values):
                raise ValueError(f"Historical/future grid mismatch for {model}")
            cache_grid = args.cache_dir / f"{model}-{scenario}-2.5deg.npy"
            check_path = args.cache_dir / f"{model}-{scenario}-validation.json"
            if cache_grid.exists():
                remapped = np.load(cache_grid)
                if check_path.exists():
                    checks.append(json.loads(check_path.read_text(encoding="utf-8")))
            else:
                anomaly = annual_temperature(future, 2015, 2100) - baseline
                remapped = lat_weights @ anomaly @ lon_weights.T
                native_global = (
                    np.sum(anomaly * native_area, axis=(1, 2)) / native_area.sum()
                )
                target_global = (
                    np.sum(remapped * target_area, axis=(1, 2)) / target_area.sum()
                )
                error = float(np.max(np.abs(native_global - target_global)))
                if error > 1e-5:
                    raise ValueError(
                        f"Remapping failed global conservation for {model}: {error}"
                    )
                check = {
                    "model": model,
                    "scenario": scenario,
                    "max_global_remapping_error_C": error,
                }
                checks.append(check)
                check_path.write_text(json.dumps(check), encoding="utf-8")
                np.save(cache_grid, remapped.astype(np.float32))
                del anomaly
            if remapped.shape != (86, 72, 144) or not np.isfinite(remapped).all():
                raise ValueError("Incomplete remapped grid")
            ensemble[scenario] += remapped / len(MODELS)
            per_model[scenario][model] = np.asarray(remapped, dtype=np.float64)
        mask_rows = catalog[
            (catalog.source_id == model)
            & (catalog.variable_id == "sftlf")
            & (catalog.grid_label == "gn")
            & (catalog.experiment_id == "historical")
        ]
        preferred = mask_rows[mask_rows.member_id == member]
        mask_row = (
            (preferred if len(preferred) else mask_rows).sort_values("version").iloc[-1]
        )
        mask = open_source(mask_row)
        if not np.array_equal(
            mask.lat.values, historical.lat.values
        ) or not np.array_equal(mask.lon.values, historical.lon.values):
            raise ValueError(f"Land-mask grid mismatch for {model}")
        land_fraction += (lat_weights @ mask.sftlf.load().values @ lon_weights.T) / (
            100 * len(MODELS)
        )

    latitudes = (LAT_EDGES[:-1] + LAT_EDGES[1:]) / 2
    longitudes = (LON_EDGES[:-1] + LON_EDGES[1:]) / 2
    city_metadata = []
    grid_lat, grid_lon = np.meshgrid(latitudes, longitudes, indexing="ij")
    for name, short, latitude, longitude in CITIES:
        phi1, phi2 = np.deg2rad(latitude), np.deg2rad(grid_lat)
        delta_lon = np.deg2rad((grid_lon - longitude + 180) % 360 - 180)
        distance = (
            6371
            * 2
            * np.arcsin(
                np.sqrt(
                    np.clip(
                        np.sin((phi2 - phi1) / 2) ** 2
                        + np.cos(phi1) * np.cos(phi2) * np.sin(delta_lon / 2) ** 2,
                        0,
                        1,
                    )
                )
            )
        )
        i, j = np.unravel_index(distance.argmin(), distance.shape)
        if not np.isfinite(distance[i, j]) or distance[i, j] > 500:
            raise ValueError(f"No nearby grid cell for {name}")
        city_metadata.append(
            {
                "name": name,
                "short": short,
                "lat": latitude,
                "lon": longitude,
                "cell": int(i * 144 + j),
                "cellLat": float(latitudes[i]),
                "cellLon": float(longitudes[j]),
                "distanceKm": round(float(distance[i, j])),
                "landPercent": round(float(land_fraction[i, j] * 100)),
            }
        )
    metadata = {
        "baseline": [1995, 2014],
        "years": list(range(2015, 2101)),
        "resolution": 2.5,
        "latEdges": LAT_EDGES.tolist(),
        "lonEdges": LON_EDGES.tolist(),
        "shape": [86, 72, 144],
        "scale": 0.01,
        "encoding": "little-endian signed int16, year/latitude/longitude, south-to-north and west-to-east",
        "models": MODELS,
        "cities": city_metadata,
        "sources": sources,
        "validation": checks,
        "files": {},
        "global": {},
        "catalog": CATALOG,
        "method": "Day-weighted annual tas anomalies relative to each model's mean of 1995–2014 annual temperatures. First-order conservative spherical remapping using native cell bounds. Equal mean of three models. Nearest display-grid cell center for city samples; land fraction is disclosed for coastal interpretation.",
    }
    zonal_rows = []
    for scenario, values in ensemble.items():
        quantized = np.rint(values / metadata["scale"]).astype("<i2")
        if np.max(np.abs(values - quantized * 0.01)) > 0.005001:
            raise ValueError("Quantization exceeded 0.005 C tolerance")
        filename = f"cmip6_grid_{scenario}.bin"
        payload = quantized.tobytes()
        temporary = args.output_dir / (filename + ".tmp")
        temporary.write_bytes(payload)
        temporary.replace(args.output_dir / filename)
        metadata["files"][scenario] = {
            "name": filename,
            "bytes": len(payload),
            "sha256": hashlib.sha256(payload).hexdigest(),
        }
        decoded = quantized.astype(float) * 0.01
        metadata["global"][scenario] = np.round(
            np.sum(decoded * target_area, axis=(1, 2)) / target_area.sum(), 6
        ).tolist()
        for year_index, year in enumerate(range(2015, 2101)):
            for band_index, center in enumerate(np.arange(-87.5, 90, 5)):
                section = slice(2 * band_index, 2 * band_index + 2)
                value = (
                    np.sum(decoded[year_index, section] * target_area[section])
                    / target_area[section].sum()
                )
                zonal_rows.append(
                    {
                        "scenario": scenario,
                        "year": year,
                        "lat": center,
                        "warming": round(float(value), 6),
                    }
                )
    # Individual models are exported at the 5° display resolution to keep the
    # browser download small; each 5° cell is the area-weighted mean of its
    # four 2.5° cells, matching how the page aggregates the ensemble grid.
    block_area = target_area.reshape(36, 2, 72, 2)
    metadata["modelShape"] = [86, 36, 72]
    metadata["modelFiles"] = {}
    metadata["modelGlobal"] = {}
    for scenario, grids in per_model.items():
        metadata["modelFiles"][scenario] = {}
        metadata["modelGlobal"][scenario] = {}
        for model in MODELS:
            fine = grids[model]
            metadata["modelGlobal"][scenario][model] = np.round(
                np.sum(fine * target_area, axis=(1, 2)) / target_area.sum(), 6
            ).tolist()
            values = (fine.reshape(86, 36, 2, 72, 2) * block_area).sum(
                axis=(2, 4)
            ) / block_area.sum(axis=(1, 3))
            quantized = np.rint(values / metadata["scale"]).astype("<i2")
            if np.max(np.abs(values - quantized * 0.01)) > 0.005001:
                raise ValueError("Quantization exceeded 0.005 C tolerance")
            filename = f"cmip6_model_{model}_{scenario}_5deg.bin"
            payload = quantized.tobytes()
            temporary = args.output_dir / (filename + ".tmp")
            temporary.write_bytes(payload)
            temporary.replace(args.output_dir / filename)
            metadata["modelFiles"][scenario][model] = {
                "name": filename,
                "bytes": len(payload),
                "sha256": hashlib.sha256(payload).hexdigest(),
            }
    pd.DataFrame(zonal_rows).to_csv(
        args.output_dir / "cmip6_gridded_zonal.csv", index=False
    )
    metadata["range"] = [
        float(min(v.min() for v in ensemble.values())),
        float(max(v.max() for v in ensemble.values())),
    ]
    temporary = args.output_dir / "cmip6_grid_metadata.json.tmp"
    temporary.write_text(json.dumps(metadata, indent=2), encoding="utf-8")
    temporary.replace(args.output_dir / "cmip6_grid_metadata.json")
    print(
        json.dumps(
            {"range": metadata["range"], "cities": city_metadata, "validation": checks},
            indent=2,
        ),
        flush=True,
    )
    print("Exported all three scenarios successfully.", flush=True)


if __name__ == "__main__":
    main()
