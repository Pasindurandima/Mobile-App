import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../core/utils/money.dart';
import '../../core/widgets/app_widgets.dart';
import 'quotation.dart';
import 'quotation_form_page.dart';
import 'quotations_providers.dart';

class QuotationDetailPage extends ConsumerStatefulWidget {
  const QuotationDetailPage({super.key, required this.quotationId});

  final String quotationId;

  @override
  ConsumerState<QuotationDetailPage> createState() =>
      _QuotationDetailPageState();
}

class _QuotationDetailPageState extends ConsumerState<QuotationDetailPage> {
  bool _busy = false;

  Future<void> _changeStatus(Quotation quotation, String status) async {
    setState(() => _busy = true);
    try {
      await ref
          .read(quotationRepositoryProvider)
          .setStatus(quotation.id, status);
      _invalidate(quotation.id);
    } catch (error) {
      _showMessage(error.toString());
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _delete(Quotation quotation) async {
    final confirmed = await showDialog<bool>(
      context: context,
      builder:
          (context) => AlertDialog(
            title: const Text('Delete quotation?'),
            content: Text(
              'Delete ${quotation.number}? This cannot be undone.',
            ),
            actions: [
              TextButton(
                onPressed: () => Navigator.pop(context, false),
                child: const Text('Keep'),
              ),
              FilledButton(
                onPressed: () => Navigator.pop(context, true),
                child: const Text('Delete'),
              ),
            ],
          ),
    );
    if (confirmed != true || !mounted) return;
    setState(() => _busy = true);
    try {
      await ref.read(quotationRepositoryProvider).deleteQuotation(quotation.id);
      if (mounted) Navigator.of(context).pop();
    } catch (error) {
      _showMessage(error.toString());
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _edit(Quotation quotation) async {
    await Navigator.of(context).push(
      MaterialPageRoute<void>(
        builder: (_) => QuotationFormPage(quotation: quotation),
      ),
    );
    _invalidate(quotation.id);
  }

  void _invalidate(String id) {
    ref.invalidate(quotationDetailProvider(id));
    ref.invalidate(quotationsProvider);
  }

  void _showMessage(String message) {
    ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(message)));
  }

  @override
  Widget build(BuildContext context) {
    final quotation = ref.watch(quotationDetailProvider(widget.quotationId));
    return Scaffold(
      appBar: AppBar(
        title: const Text('Quotation'),
        actions: [
          if (quotation.valueOrNull?.isEditable ?? false)
            IconButton(
              tooltip: 'Delete quotation',
              onPressed: _busy ? null : () => _delete(quotation.valueOrNull!),
              icon: const Icon(Icons.delete_outline),
            ),
        ],
      ),
      body: quotation.when(
        loading: () => const AppLoading(),
        error:
            (error, _) => AppError(
              message: error.toString(),
              onRetry:
                  () => ref.invalidate(
                    quotationDetailProvider(widget.quotationId),
                  ),
            ),
        data: (item) {
          if (item == null) {
            return const AppEmpty(
              title: 'Quotation not found',
              message:
                  'It may have been removed or you may not have access to it.',
            );
          }
          return Stack(
            children: [
              ListView(
                padding: const EdgeInsets.fromLTRB(16, 8, 16, 32),
                children: [
                  _QuotationHeader(quotation: item),
                  if (item.isEditable)
                    Padding(
                      padding: const EdgeInsets.only(bottom: 12),
                      child: OutlinedButton.icon(
                        onPressed: _busy ? null : () => _edit(item),
                        icon: const Icon(Icons.edit_outlined),
                        label: const Text('Edit draft'),
                      ),
                    ),
                  const AppSectionTitle('Items'),
                  for (final line in item.items)
                    Card(
                      child: ListTile(
                        title: Text(line.name),
                        subtitle: Text(
                          '${line.quantity} × ${MoneyUtils.format(line.unitPrice)}',
                        ),
                        trailing: Text(MoneyUtils.format(line.lineTotal)),
                      ),
                    ),
                  const SizedBox(height: 8),
                  _Totals(quotation: item),
                  if ((item.notes ?? '').isNotEmpty) ...[
                    const AppSectionTitle('Notes'),
                    AppCard(child: Text(item.notes!)),
                  ],
                  const AppSectionTitle('Update status'),
                  ..._availableTransitions(item.status).map(
                    (status) => Padding(
                      padding: const EdgeInsets.only(bottom: 8),
                      child: OutlinedButton(
                        onPressed:
                            _busy ? null : () => _changeStatus(item, status),
                        child: Text(_transitionLabel(status)),
                      ),
                    ),
                  ),
                ],
              ),
              if (_busy)
                const Positioned.fill(
                  child: ColoredBox(
                    color: Color(0x33000000),
                    child: Center(child: CircularProgressIndicator()),
                  ),
                ),
            ],
          );
        },
      ),
    );
  }
}

class _QuotationHeader extends StatelessWidget {
  const _QuotationHeader({required this.quotation});

  final Quotation quotation;

  @override
  Widget build(BuildContext context) {
    return AppCard(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Expanded(
                child: Text(
                  quotation.number,
                  style: Theme.of(context).textTheme.titleLarge,
                ),
              ),
              Chip(
                label: Text(
                  quotation.status[0].toUpperCase() +
                      quotation.status.substring(1),
                ),
              ),
            ],
          ),
          const SizedBox(height: 8),
          Text(
            quotation.customerName,
            style: Theme.of(context).textTheme.titleMedium,
          ),
          const SizedBox(height: 4),
          Text('Issued ${MoneyUtils.formatDate(quotation.date)}'),
          if (quotation.validUntil != null)
            Text('Valid until ${MoneyUtils.formatDate(quotation.validUntil)}'),
        ],
      ),
    );
  }
}

class _Totals extends StatelessWidget {
  const _Totals({required this.quotation});

  final Quotation quotation;

  @override
  Widget build(BuildContext context) {
    return AppCard(
      child: Column(
        children: [
          _TotalRow(label: 'Subtotal', value: quotation.subtotal),
          _TotalRow(label: 'Discount', value: -quotation.discount),
          const Divider(),
          _TotalRow(
            label: 'Total',
            value: quotation.total,
            bold: true,
          ),
        ],
      ),
    );
  }
}

class _TotalRow extends StatelessWidget {
  const _TotalRow({
    required this.label,
    required this.value,
    this.bold = false,
  });

  final String label;
  final double value;
  final bool bold;

  @override
  Widget build(BuildContext context) {
    final style = TextStyle(
      fontWeight: bold ? FontWeight.bold : FontWeight.normal,
    );
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 4),
      child: Row(
        children: [
          Expanded(child: Text(label, style: style)),
          Text(MoneyUtils.format(value), style: style),
        ],
      ),
    );
  }
}

List<String> _availableTransitions(String status) => switch (status) {
  'draft' => ['sent', 'cancelled'],
  'sent' => ['accepted', 'rejected', 'expired', 'cancelled'],
  _ => const [],
};

String _transitionLabel(String status) => switch (status) {
  'sent' => 'Mark as sent',
  'accepted' => 'Mark as accepted',
  'rejected' => 'Mark as rejected',
  'expired' => 'Mark as expired',
  'cancelled' => 'Cancel quotation',
  _ => status,
};
