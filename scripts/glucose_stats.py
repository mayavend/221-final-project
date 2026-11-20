"""Calculate glucose summaries from JSON on stdin; no external dependencies."""
import json
import sys
from datetime import datetime, timezone, timedelta
from statistics import mean


def calculate(entries, now=None):
    now = now or datetime.now(timezone.utc)
    readings = []
    for entry in entries:
        value = entry.get('glucose')
        if not isinstance(value, (int, float)) or isinstance(value, bool):
            continue
        stamp = datetime.fromisoformat(entry['timestamp'].replace('Z', '+00:00'))
        readings.append((value, entry.get('readingType', ''), stamp))

    def average(values):
        return round(mean(values), 2) if values else None

    values = [r[0] for r in readings]
    recent = [v for v, _, stamp in readings if now - timedelta(days=7) <= stamp <= now]
    previous = [v for v, _, stamp in readings if now - timedelta(days=14) <= stamp < now - timedelta(days=7)]
    return {
        'units': 'mg/dL', 'count': len(values),
        'average': average(values), 'minimum': min(values) if values else None,
        'maximum': max(values) if values else None,
        'fasting_average': average([v for v, kind, _ in readings if kind == 'Fasting']),
        'after_meal_average': average([v for v, kind, _ in readings if kind == 'After Meal']),
        'last_7_days_count': len(recent), 'last_7_days_average': average(recent),
        'previous_7_days_count': len(previous), 'previous_7_days_average': average(previous),
        'above_180_count': sum(v > 180 for v in values),
        'below_70_count': sum(v < 70 for v in values),
        'limitations': 'Self-reported readings; missing data and irregular timing may bias averages. Context notes are not included; causes cannot be established.',
    }


if __name__ == '__main__':
    print(json.dumps(calculate(json.load(sys.stdin)), allow_nan=False))
