import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../core/utils/money.dart';
import '../../core/widgets/app_widgets.dart';
import '../../providers/app_providers.dart';
import '../dashboard/dashboard_page.dart' show SummaryTile;

final _incomePaymentsProvider = FutureProvider<List<Map<String, dynamic>>>((
  ref,
) async {
  final businessId = await ref.watch(selectedBusinessProvider.future);
  if (businessId == null) return [];
  final rows = await ref
      .watch(supabaseProvider)
      .from('customer_invoice_payments')
      .select(
        'id, amount, payment_method, paid_on, status, reference_number, '
        'customer_invoices(invoice_number, customers(customer_name))',
      )
      .eq('business_id', businessId)
      .order('paid_on', ascending: false);
  return (rows as List)
      .map((row) => Map<String, dynamic>.from(row as Map))
      .toList();
});

class IncomePage extends ConsumerWidget {
  const IncomePage({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final payments = ref.watch(_incomePaymentsProvider);
    final business = ref.watch(currentBusinessProvider).value;
    final currency = business?.currencyCode ?? 'LKR';

    return payments.when(
      loading: () => const AppLoading(),
      error:
          (error, _) => AppError(
            message: error.toString(),
            onRetry: () => ref.invalidate(_incomePaymentsProvider),
          ),
      data: (items) {
        final active =
            items.where((item) => item['status'] == 'active').toList();
        final total = active.fold<double>(
          0,
          (sum, item) => sum + (item['amount'] as num).toDouble(),
        );

        return RefreshIndicator(
          onRefresh: () async => ref.invalidate(_incomePaymentsProvider),
          child: ListView(
            padding: const EdgeInsets.all(16),
            children: [
              SummaryTile(
                label: 'Total received',
                value: MoneyUtils.format(total, currency),
                icon: Icons.trending_up,
                color: Colors.green,
              ),
              const SizedBox(height: 18),
              const AppSectionTitle('Customer payment history'),
              if (items.isEmpty)
                const AppEmpty(
                  title: 'No money received',
                  message: 'Customer invoice payments will appear here.',
                )
              else
                for (final item in items)
                  _IncomePaymentCard(item: item, currency: currency),
            ],
          ),
        );
      },
    );
  }
}

class _IncomePaymentCard extends StatelessWidget {
  const _IncomePaymentCard({required this.item, required this.currency});

  final Map<String, dynamic> item;
  final String currency;

  @override
  Widget build(BuildContext context) {
    final invoice = item['customer_invoices'] as Map<String, dynamic>?;
    final customer = invoice?['customers'] as Map<String, dynamic>?;
    final reversed = item['status'] == 'reversed';
    return Card(
      child: ListTile(
        leading: Icon(
          Icons.payments_outlined,
          color: reversed ? Colors.grey : Colors.green,
        ),
        title: Text(customer?['customer_name'] as String? ?? 'Customer'),
        subtitle: Text(
          '${invoice?['invoice_number'] ?? 'Invoice'} · '
          '${item['payment_method']} · '
          '${MoneyUtils.formatDate(item['paid_on'] as String?)}',
        ),
        trailing: Text(
          MoneyUtils.format((item['amount'] as num).toDouble(), currency),
          style: TextStyle(
            color: reversed ? Colors.grey : Colors.green,
            fontWeight: FontWeight.bold,
            decoration: reversed ? TextDecoration.lineThrough : null,
          ),
        ),
      ),
    );
  }
}
