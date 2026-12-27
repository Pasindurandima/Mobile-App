import 'package:credtrack_flutter/core/utils/money.dart';
import 'package:flutter_test/flutter_test.dart';

void main() {
  test('MoneyUtils parses comma-separated money', () {
    expect(MoneyUtils.parse('12,500.50'), 12500.50);
  });

  test('MoneyUtils formats ISO dates', () {
    expect(MoneyUtils.isoDate(DateTime(2026, 12, 22)), '2026-12-22');
  });
}
