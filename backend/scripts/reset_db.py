import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from seed_data import seed_database

if __name__ == "__main__":
    result = seed_database(force_reset=True)
    print("Database reset and re-seeded:", result)
