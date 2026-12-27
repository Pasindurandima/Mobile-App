import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../core/utils/money.dart';
import '../../core/widgets/app_widgets.dart';
import '../dashboard/dashboard_page.dart' show SummaryTile;
import '../../models/models.dart';
import '../../providers/app_providers.dart';

class DuePage extends ConsumerWidget {
  const DuePage({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final purchases = ref.watch(purchasesProvider);
    final invoices = ref.watch(invoicesProvider);
    final business = ref.watch(currentBusinessProvider).value;

    if (purchases.isLoading || invoices.isLoading) {
      return const AppLoading();
    }
    if (purchases.hasError) {
      return AppError(
        message: purchases.error.toString(),
        onRetry: () => ref.invalidate(purchasesProvider),
      );
    }
    if (invoices.hasError) {
      return AppError(
        message: invoices.error.toString(),
        onRetry: () => ref.invalidate(invoicesProvider),
      );
    }

    final purchaseItems =
        (purchases.value ?? [])
            .where((purchase) => purchase.outstanding > 0)
            .toList()
          ..sort(_compareDueDate);
    final invoiceItems =
        (invoices.value ?? [])
            .where((invoice) => invoice.outstanding > 0)
            .toList()
          ..sort(_compareInvoiceDueDate);
    final payTotal = purchaseItems.fold<double>(
      0,
      (sum, item) => sum + item.outstanding,
    );
    final collectTotal = invoiceItems.fold<double>(
      0,
      (sum, item) => sum + item.outstanding,
    );
    final currency = business?.currencyCode ?? 'LKR';

    return RefreshIndicator(
      onRefresh: () async {
        ref.invalidate(purchasesProvider);
        ref.invalidate(invoicesProvider);
      },
      child: ListView(
        padding: const EdgeInsets.all(16),
        children: [
          Row(
            children: [
              Expanded(
                child: SummaryTile(
                  label: 'To pay suppliers',
                  value: MoneyUtils.format(payTotal, currency),
                  icon: Icons.storefront_outlined,
                  color: Colors.orange,
                ),
              ),
              const SizedBox(width: 10),
              Expanded(
                child: SummaryTile(
                  label: 'To collect',
                  value: MoneyUtils.format(collectTotal, currency),
                  icon: Icons.people_outline,
                  color: Colors.blue,
                ),
              ),
            ],
          ),
          const SizedBox(height: 18),
          const AppSectionTitle('Supplier payments due'),
          if (purchaseItems.isEmpty)
            const AppEmpty(
              title: 'Nothing to pay',
              message: 'There are no unpaid supplier purchases.',
            )
          else
            for (final purchase in purchaseItems)
              _PurchaseDueCard(purchase: purchase, currency: currency),
          const SizedBox(height: 18),
          const AppSectionTitle('Customer payments due'),
          if (invoiceItems.isEmpty)
            const AppEmpty(
              title: 'Nothing to collect',
              message: 'There are no unpaid customer invoices.',
            )
          else
            for (final invoice in invoiceItems)
              _InvoiceDueCard(invoice: invoice, currency: currency),
        ],
      ),
    );
  }

  static int _compareDueDate(Purchase a, Purchase b) =>
      (a.dueDate ?? '9999-12-31').compareTo(b.dueDate ?? '9999-12-31');

  static int _compareInvoiceDueDate(CustomerInvoice a, CustomerInvoice b) =>
      a.dueDate.compareTo(b.dueDate);
}

class _PurchaseDueCard extends StatelessWidget {
  const _PurchaseDueCard({required this.purchase, required this.currency});

  final Purchase purchase;
  final String currency;

  @override
  Widget build(BuildContext context) => Card(
    child: ListTile(
      leading: const Icon(Icons.storefront_outlined),
      title: Text(purchase.supplierName),
      subtitle: Text(
        '${purchase.invoiceNumber} · Due ${MoneyUtils.formatDate(purchase.dueDate)}',
      ),
      trailing: Text(
        MoneyUtils.format(purchase.outstanding, currency),
        style: const TextStyle(
          color: Colors.orange,
          fontWeight: FontWeight.bold,
        ),
      ),
    ),
  );
}

class _InvoiceDueCard extends StatelessWidget {
  const _InvoiceDueCard({required this.invoice, required this.currency});

  final CustomerInvoice invoice;
  final String currency;

  @override
  Widget build(BuildContext context) => Card(
    child: ListTile(
      leading: const Icon(Icons.people_outline),
      title: Text(invoice.customerName),
      subtitle: Text(
        '${invoice.number} · Due ${MoneyUtils.formatDate(invoice.dueDate)}',
      ),
      trailing: Text(
        MoneyUtils.format(invoice.outstanding, currency),
        style: const TextStyle(color: Colors.blue, fontWeight: FontWeight.bold),
      ),
    ),
  );
}
