"""deterministic exploratory analyses using saved manual glucose records"""
import json
import math
import re
import sys
from collections import defaultdict
from datetime import datetime, timezone, timedelta
from statistics import mean
from zoneinfo import ZoneInfo


def summary(rows):
    values = [r['glucose'] for r in rows]
    return {'count': len(values), 'days': len({r['day'] for r in rows}),
            'average': round(mean(values), 2) if values else None,
            'minimum': min(values) if values else None, 'maximum': max(values) if values else None}


def exercise_status(note):
    note = note.strip().lower()
    if re.fullmatch(r'(no exercise|no workout|rest day|none|did not exercise|no physical activity)[.!]?', note):
        return 'rest'
    if re.search(r'\b(no|not|without|skip\w*|didn.t)\b', note):
        return None
    if re.search(r'\b(walk\w*|ran|running|jog\w*|swam|swim\w*|cycl\w*|bik\w*|yoga|workout|exercised|weights)\b', note):
        return 'exercise'
    return None


def comparison(first, second, config):
    a, b = summary(first), summary(second)
    enough = all(g['count'] >= config['min_readings'] and g['days'] >= config['min_days'] for g in [a, b])
    return {'first': a, 'second': b, 'enough_data': enough,
            'difference_first_minus_second': round(a['average'] - b['average'], 2) if enough else None,
            'limitations': ['Exploratory association only; this does not establish causation',
                            'Each group needs the configured minimum readings and distinct days',
                            'Repeated readings and unmeasured factors can bias comparisons']}


def basic_statistics(rows, config):
    return {**summary(rows), 'fasting': summary([r for r in rows if r['readingType'] == 'Fasting']),
            'after_meal': summary([r for r in rows if r['readingType'] == 'After Meal']),
            'enough_data': bool(rows), 'limitations': ['Sparse manual readings cannot describe all daily glucose levels']}


def exercise_comparison(rows, config):
    by_day = defaultdict(set)
    for row in rows:
        status = exercise_status(row['exerciseNote'])
        if status:
            by_day[row['day']].add(status)
    groups = {'exercise': [], 'rest': []}
    excluded = 0
    for row in rows:
        statuses = by_day[row['day']]
        if len(statuses) == 1:
            groups[next(iter(statuses))].append(row)
        else:
            excluded += 1
    # compare only matching reading types and local time blocks
    strata = defaultdict(lambda: {'exercise': [], 'rest': []})
    for group, records in groups.items():
        for row in records:
            if row['readingType']:
                strata[(row['readingType'], row['hour'] // 4)][group].append(row)
    matched = []
    for (kind, block), pair in sorted(strata.items()):
        result = comparison(pair['exercise'], pair['rest'], config)
        if pair['exercise'] and pair['rest']:
            matched.append({'reading_type': kind, 'local_hours': f'{block*4:02d}:00-{block*4+4:02d}:00', **result})
    return {'exercise': summary(groups['exercise']), 'explicit_no_exercise': summary(groups['rest']),
            'matched_comparisons': matched, 'excluded_unknown_or_conflicting_readings': excluded,
            'enough_data': any(item['enough_data'] for item in matched),
            'limitations': ['Missing exercise notes never mean no exercise',
                            'Only explicit activity or rest notes classify a day; conflicting days are excluded',
                            'Comparisons use the same reading type and four-hour local time block',
                            'Activity timing is unknown; same-day association is not an exercise effect']}


def sleep_comparison(rows, config):
    fasting = [r for r in rows if r['readingType'] == 'Fasting']
    valid = [r for r in fasting if r['sleepHours'] is not None]
    shorter = [r for r in valid if r['sleepHours'] < config['sleep_cutoff']]
    longer = [r for r in valid if r['sleepHours'] >= config['sleep_cutoff']]
    result = comparison(shorter, longer, config)
    result.update({'first_label': 'shorter sleep', 'second_label': 'longer sleep',
                   'sleep_cutoff_hours': config['sleep_cutoff'], 'missing_sleep_readings': len(fasting)-len(valid)})
    result['limitations'].append('Assumes sleep hours logged with a fasting reading describe the preceding night; timing is not independently verified')
    return result


def meal_comparison(rows, config):
    result = comparison([r for r in rows if r['readingType'] == 'After Meal'],
                        [r for r in rows if r['readingType'] == 'Fasting'], config)
    result.update({'first_label': 'after meal', 'second_label': 'fasting', 'paired_meal_changes': None})
    result['limitations'].append('These are different reading contexts, not a matched meal effect; meal identifiers and pre/post meal timing are unavailable so no meals are paired or ranked')
    return result


def trend_comparison(rows, config):
    start, end = config['start'], config['end']
    middle = start + (end-start)/2
    result = comparison([r for r in rows if r['stamp'] >= middle], [r for r in rows if r['stamp'] < middle], config)
    result.update({'first_label': 'later half', 'second_label': 'earlier half', 'split_at': middle.isoformat()})
    result['limitations'].append('Changing reading-type mix can explain overall averages; inspect matching reading types')
    result['by_reading_type'] = {kind: comparison([r for r in rows if r['stamp'] >= middle and r['readingType'] == kind],
                                               [r for r in rows if r['stamp'] < middle and r['readingType'] == kind], config)
                               for kind in ['Fasting', 'Before Meal', 'After Meal', 'Bedtime']}
    return result


FUNCTIONS = {'basic': basic_statistics, 'exercise': exercise_comparison, 'sleep': sleep_comparison,
             'meals': meal_comparison, 'trend': trend_comparison}


def analyze(payload, now=None):
    now = now or datetime.now(timezone.utc)
    plan = payload['plan']
    zone = ZoneInfo(payload.get('timezone', 'UTC'))
    period = plan['period']
    end = now
    local_now = now.astimezone(zone)
    if period == 'today':
        start = local_now.replace(hour=0, minute=0, second=0, microsecond=0)
    elif period == 'this_week':
        start = (local_now-timedelta(days=local_now.weekday())).replace(hour=0, minute=0, second=0, microsecond=0)
    elif period == 'this_month':
        start = local_now.replace(day=1, hour=0, minute=0, second=0, microsecond=0)
    else:
        start = now-timedelta(days={'last_7_days': 7, 'last_30_days': 30, 'all': 36500}[period])
    config = {'start': start, 'end': end, 'min_readings': payload.get('min_readings', 3),
              'min_days': payload.get('min_days', 3), 'sleep_cutoff': payload.get('sleep_cutoff', 7)}
    rows, invalid, missing, outside = [], 0, 0, 0
    for raw in payload['entries']:
        try:
            value = raw.get('glucose')
            if value is None:
                missing += 1
                continue
            if isinstance(value, bool) or not isinstance(value, (int, float)) or not math.isfinite(value) or not 0 < value <= 2000:
                raise ValueError()
            stamp = datetime.fromisoformat(raw['timestamp'].replace('Z', '+00:00'))
            if stamp.tzinfo is None:
                raise ValueError()
            if stamp > end or stamp < start:
                outside += 1
                continue
            kind = raw.get('readingType', '')
            if plan['reading_type'] != 'all' and kind != plan['reading_type']:
                continue
            local = stamp.astimezone(zone)
            sleep = raw.get('sleepHours')
            if isinstance(sleep, bool) or not isinstance(sleep, (int, float)) or not math.isfinite(sleep) or not 0 <= sleep <= 24:
                sleep = None
            rows.append({'glucose': value, 'stamp': stamp, 'day': local.date().isoformat(), 'hour': local.hour,
                         'readingType': kind, 'exerciseNote': str(raw.get('exerciseNote', '')), 'sleepHours': sleep})
        except (ValueError, KeyError, TypeError):
            invalid += 1
    return {'units': 'mg/dL', 'period': {'start': start.isoformat(), 'end': end.isoformat(), 'timezone': str(zone)},
            'sample': summary(rows), 'missing_glucose': missing, 'invalid_records': invalid,
            'outside_period_or_future': outside, 'missing_exercise': sum(not r['exerciseNote'].strip() for r in rows),
            'missing_reading_type': sum(not r['readingType'] for r in rows),
            'thresholds': {'minimum_readings_per_group': config['min_readings'], 'minimum_days_per_group': config['min_days']},
            'analyses': {name: FUNCTIONS[name](rows, config) for name in plan['analyses']},
            'limitations': ['Manual self-reported records only; true CGM time in range is not available',
                            'Thresholds are exploratory data quality safeguards, not clinical validation criteria']}


if __name__ == '__main__':
    print(json.dumps(analyze(json.load(sys.stdin)), allow_nan=False))
