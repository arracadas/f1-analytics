#!/usr/bin/env python3
"""Emit SQL that loads docs/f1_circuits/*.png into f1_analytics.assets.circuit_images.

Purely local: reads the PNGs, base64-encodes them, and prints SQL to stdout.
Run with the MotherDuck CLI logged in:

    python scripts/load_circuit_images.py > /tmp/circuit_images.sql
    motherduck query --database f1_analytics --file /tmp/circuit_images.sql
"""
import base64
from pathlib import Path

BASE = Path(__file__).resolve().parent.parent / "docs" / "f1_circuits"

# circuit name (analytics.race_schedule.circuit) -> image file
MAP = {
    "Albert Park Circuit": "01 - Melbourne.png",
    "Shanghai International Circuit": "02 - Shanghai.png",
    "Suzuka International Circuit": "03 - Suzuka.png",
    "Bahrain International Circuit": "04 - Sakhir.png",
    "Jeddah Corniche Circuit": "05 - Jeddah.png",
    "Miami International Autodrome": "06 - Miami.png",
    "Circuit Gilles Villeneuve": "07 - Montreal.png",
    "Circuit de Monaco": "08 - Monte Carlo.png",
    "Circuit de Barcelona-Catalunya": "09 - Barcelona.png",
    "Red Bull Ring": "10 - Spielberg.png",
    "Silverstone Circuit": "11 - Silverstone.png",
    "Circuit de Spa-Francorchamps": "12 - Spa.png",
    "Hungaroring": "13 - Hungaroring.png",
    "Circuit Zandvoort": "14 - Zandvoort.png",
    "Autodromo Nazionale Monza": "15 - Monza.png",
    "Circuito de Madring": "16 - Madrid.png",
    "Baku City Circuit": "17 - Baku.png",
    "Marina Bay Street Circuit": "18 - Marina Bay.png",
    "Circuit of The Americas": "19 - Austin.png",
    "Autódromo Hermanos Rodríguez": "20 - Mexico City.png",
    "Autodromo José Carlos Pace | Interlagos": "21 - Interlagos.png",
    "Las Vegas Strip Circuit": "22 - Las Vegas.png",
    "Lusail International Circuit": "23 - Lusail.png",
    "Yas Marina Circuit": "24 - Yas Marina.png",
}
DUMMY_KEY = "__dummy__"


def esc(s: str) -> str:
    return s.replace("'", "''")


def main() -> None:
    print("CREATE SCHEMA IF NOT EXISTS f1_analytics.assets;")
    print("CREATE OR REPLACE TABLE f1_analytics.assets.circuit_images(circuit VARCHAR PRIMARY KEY, image BLOB, source_file VARCHAR);")
    rows = [(c, f) for c, f in MAP.items()] + [(DUMMY_KEY, "dummy.png")]
    for circuit, fname in rows:
        b64 = base64.b64encode((BASE / fname).read_bytes()).decode("ascii")
        print(f"INSERT INTO f1_analytics.assets.circuit_images VALUES ('{esc(circuit)}', decode('{b64}'), '{esc(fname)}');")


if __name__ == "__main__":
    main()
