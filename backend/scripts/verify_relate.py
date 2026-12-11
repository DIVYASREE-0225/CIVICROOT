import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.database.relate_adapter import adapter
from scripts.seed_data import seed_database


def main():
    seed_database(force_reset=False)
    health = adapter.health_check()
    print("Relate Health:", json.dumps(health, indent=2))
    nearby = adapter.find_nearby_complaints(17.4418, 78.3955, 800)
    print(f"Nearby complaints to Madhapur Gateway (800m): {len(nearby)}")
    eco = adapter.get_asset_ecosystem("AST-PIPE-101")
    print(f"AST-PIPE-101 ecosystem -> complaints: {len(eco['complaints'])}, repairs: {len(eco['repairs'])}, depts: {len(eco['departments'])}")
    sp = adapter.get_shortest_path("CMP-2026-001", "CON-101")
    print(f"Shortest path CMP-2026-001 -> CON-101 hops: {sp['length']}")


if __name__ == "__main__":
    main()
