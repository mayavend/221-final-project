"""synthetic calculation tests without model access"""
import unittest
from datetime import datetime, timezone
from glucose_stats import analyze

NOW = datetime(2026, 11, 20, 20, tzinfo=timezone.utc)


def record(day, value, exercise='', sleep=None, kind='Fasting', hour=8):
    return {'timestamp': f'2026-11-{day:02d}T{hour:02d}:00:00Z', 'glucose': value,
            'exerciseNote': exercise, 'sleepHours': sleep, 'readingType': kind}


def run(rows, analyses=None, period='last_30_days', **options):
    return analyze({'entries': rows, 'plan': {'analyses': analyses or ['basic'], 'period': period, 'reading_type': 'all'}, **options}, NOW)


class Calculations(unittest.TestCase):
    def test_basic_and_dates(self):
        result = run([record(19, 100), record(20, 200, kind='After Meal'), record(1, 900)], period='this_week')
        self.assertEqual(result['analyses']['basic']['average'], 150)
        self.assertEqual(result['sample']['days'], 2)
        self.assertEqual(result['sample']['minimum'], 100)
        self.assertEqual(result['sample']['maximum'], 200)
        self.assertEqual(result['analyses']['basic']['fasting']['average'], 100)
        self.assertEqual(result['outside_period_or_future'], 1)

    def test_exercise(self):
        rows = [record(d, 100, 'walked 20 minutes') for d in [1, 2, 3]]
        rows += [record(d, 130, 'no exercise') for d in [4, 5, 6]]
        rows += [record(7, 900), record(8, 900, 'no walking today')]
        result = run(rows, ['exercise'])['analyses']['exercise']
        self.assertTrue(result['enough_data'])
        self.assertEqual(result['exercise']['count'], 3)
        self.assertEqual(result['explicit_no_exercise']['days'], 3)
        self.assertEqual(result['matched_comparisons'][0]['difference_first_minus_second'], -30)
        self.assertEqual(result['excluded_unknown_or_conflicting_readings'], 2)

    def test_conflict_and_incompatible(self):
        rows = [record(1, 100, 'walking'), record(1, 120, 'rest day')]
        rows += [record(d, 130, 'walking', kind='After Meal') for d in [2, 3, 4]]
        rows += [record(d, 110, 'no exercise') for d in [5, 6, 7]]
        result = run(rows, ['exercise'])['analyses']['exercise']
        self.assertFalse(result['enough_data'])
        self.assertEqual(result['excluded_unknown_or_conflicting_readings'], 2)

    def test_sleep_and_meals(self):
        rows = [record(d, 125, sleep=5) for d in [1, 2, 3]] + [record(d, 115, sleep=8) for d in [4, 5, 6]]
        result = run(rows, ['sleep', 'meals'])['analyses']
        self.assertEqual(result['sleep']['difference_first_minus_second'], 10)
        self.assertTrue(result['sleep']['enough_data'])
        self.assertFalse(result['meals']['enough_data'])
        self.assertIsNone(result['meals']['paired_meal_changes'])

    def test_sparse_invalid_and_missing(self):
        rows = [record(1, 100, 'walking'), record(2, 120, 'rest day'), record(3, None), record(4, -10), {'glucose': 100, 'timestamp': 'invalid'}]
        result = run(rows, ['exercise', 'sleep'])
        self.assertEqual(result['invalid_records'], 2)
        self.assertEqual(result['missing_glucose'], 1)
        self.assertFalse(result['analyses']['exercise']['enough_data'])
        self.assertIsNone(result['analyses']['exercise']['matched_comparisons'][0]['difference_first_minus_second'])
        self.assertFalse(run([])['analyses']['basic']['enough_data'])

    def test_trend_and_timezone(self):
        result = run([record(d, 100) for d in [1, 2, 3]] + [record(d, 120) for d in [18, 19, 20]], ['trend'])
        self.assertEqual(result['analyses']['trend']['difference_first_minus_second'], 20)
        local = run([record(20, 100, hour=1)], period='today', timezone='America/Los_Angeles')
        self.assertEqual(local['sample']['count'], 0)


if __name__ == '__main__':
    unittest.main()
