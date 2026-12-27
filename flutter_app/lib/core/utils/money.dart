import 'package:intl/intl.dart';

class MoneyUtils {
  static double parse(String value) {
    final clean = value.trim().replaceAll(',', '');
    return double.tryParse(clean) ?? 0;
  }

  static String format(double value, [String currency = 'LKR']) {
    final formatter = NumberFormat.currency(
      locale: 'en_US',
      symbol: '$currency ',
      decimalDigits: 2,
    );
    return formatter.format(value);
  }

  static String formatDate(String? value) {
    if (value == null || value.isEmpty) return '-';
    final parsed = DateTime.tryParse(value);
    if (parsed == null) return value;
    return DateFormat('dd MMM yyyy').format(parsed);
  }

  static String isoDate(DateTime value) =>
      '${value.year.toString().padLeft(4, '0')}-'
      '${value.month.toString().padLeft(2, '0')}-'
      '${value.day.toString().padLeft(2, '0')}';
}
