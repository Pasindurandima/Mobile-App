import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../core/utils/money.dart';
import '../../core/widgets/app_widgets.dart';
import 'quotation.dart';
import 'quotation_detail_page.dart';
import 'quotation_form_page.dart';
import 'quotations_providers.dart';

class QuotationsPage extends ConsumerWidget {
  const QuotationsPage({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final quotations = ref.watch(quotationsProvider);
    return Scaffold(
      backgroundColor: Colors.transparent,
      floatingActionButton: FloatingActionButton.extended(
        onPressed:
            () => Navigator.of(context)
                .push(
                  MaterialPageRoute<void>(
                    builder: (_) => const QuotationFormPage(),
                  ),
                )
                .then((_) => ref.invalidate(quotationsProvider)),
        icon: const Icon(Icons.add),
        label: const Text('New quote'),
      ),
      body: quotations.when(
        loading: () => const AppLoading(),
        error:
            (error, _) => AppError(
              message: error.toString(),
              onRetry: () => ref.invalidate(quotationsProvider),
            ),
        data:
            (items) => RefreshIndicator(
              onRefresh: () async {
                ref.invalidate(quotationsProvider);
                await ref.read(quotationsProvider.future);
              },
              child:
                  items.isEmpty
                      ? ListView(
                        children: [
                          SizedBox(
                            height: MediaQuery.sizeOf(context).height * 0.65,
                            child: const AppEmpty(
                              title: 'No quotations yet',
                              message:
                                  'Create a quote with customer, items, and pricing to get started.',
                            ),
                          ),
                        ],
                      )
                      : ListView(
                        padding: const EdgeInsets.all(16),
                        children: [
                          for (final quotation in items)
                            _QuotationTile(
                              quotation: quotation,
                              onTap: () async {
                                await Navigator.of(context).push(
                                  MaterialPageRoute<void>(
                                    builder:
                                        (_) => QuotationDetailPage(
                                          quotationId: quotation.id,
                                        ),
                                  ),
                                );
                                ref.invalidate(quotationsProvider);
                              },
                            ),
                        ],
                      ),
            ),
      ),
    );
  }
}

class _QuotationTile extends StatelessWidget {
  const _QuotationTile({required this.quotation, required this.onTap});

  final Quotation quotation;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    return Card(
      child: ListTile(
        leading: const CircleAvatar(child: Icon(Icons.request_quote_outlined)),
        title: Text(quotation.customerName),
        subtitle: Text(
          '${quotation.number} · ${MoneyUtils.formatDate(quotation.date)}',
        ),
        trailing: Column(
          mainAxisAlignment: MainAxisAlignment.center,
          crossAxisAlignment: CrossAxisAlignment.end,
          children: [
            Text(
              MoneyUtils.format(quotation.total),
              style: const TextStyle(fontWeight: FontWeight.bold),
            ),
            Text(
              _statusLabel(quotation.status),
              style: TextStyle(
                color: _statusColor(quotation.status),
                fontSize: 12,
              ),
            ),
          ],
        ),
        onTap: onTap,
      ),
    );
  }
}

String _statusLabel(String status) =>
    status[0].toUpperCase() + status.substring(1);

Color _statusColor(String status) => switch (status) {
  'accepted' => Colors.green,
  'rejected' || 'cancelled' => Colors.red,
  'expired' => Colors.grey,
  'sent' => Colors.blue,
  _ => Colors.orange,
};
