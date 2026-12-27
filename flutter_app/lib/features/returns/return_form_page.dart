import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../core/utils/money.dart';
import '../../core/widgets/app_widgets.dart';
import '../../models/models.dart';
import '../../providers/app_providers.dart';
import 'sales_return.dart';
import 'returns_providers.dart';

class ReturnFormPage extends ConsumerStatefulWidget {
  const ReturnFormPage({super.key});

  @override
  ConsumerState<ReturnFormPage> createState() => _ReturnFormPageState();
}

class _ReturnFormPageState extends ConsumerState<ReturnFormPage> {
  final _formKey = GlobalKey<FormState>();
  final _notes = TextEditingController();
  final Map<String, double> _quantities = {};
  final Map<String, String> _reasons = {};
  List<Map<String, dynamic>> _invoiceItems = [];
  String? _invoiceId;
  bool _loadingItems = false;
  bool _busy = false;

  @override
  void dispose() {
    _notes.dispose();
    super.dispose();
  }

  Future<void> _selectInvoice(String? invoiceId) async {
    setState(() {
      _invoiceId = invoiceId;
      _invoiceItems = [];
      _quantities.clear();
      _reasons.clear();
      _loadingItems = invoiceId != null;
    });
    if (invoiceId == null) return;
    try {
      final items = await ref
          .read(returnsRepositoryProvider)
          .getInvoiceItems(invoiceId);
      if (!mounted) return;
      setState(() {
        _invoiceItems = items;
        _loadingItems = false;
      });
    } catch (error) {
      if (!mounted) return;
      setState(() => _loadingItems = false);
      _showMessage(error.toString());
    }
  }

  Future<void> _save() async {
    if (!(_formKey.currentState?.validate() ?? false)) return;
    final items =
        _invoiceItems
            .where((item) => _quantities.containsKey(item['id'] as String))
            .map(
              (item) => SalesReturnItemDraft(
                invoiceItemId: item['id'] as String,
                quantity: _quantities[item['id']]!,
                reason: _reasons[item['id']]?.trim() ?? '',
              ),
            )
            .toList();
    if (_invoiceId == null || items.isEmpty) {
      _showMessage('Select an invoice and at least one item');
      return;
    }
    if (items.any((item) => item.quantity <= 0 || item.reason.isEmpty)) {
      _showMessage('Enter a valid quantity and reason for each selected item');
      return;
    }
    setState(() => _busy = true);
    try {
      await ref.read(returnsRepositoryProvider).createReturn(
        invoiceId: _invoiceId!,
        items: items,
        notes: _notes.text.trim().isEmpty ? null : _notes.text.trim(),
      );
      if (mounted) Navigator.of(context).pop();
    } catch (error) {
      _showMessage(error.toString());
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  void _showMessage(String message) {
    ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(message)));
  }

  @override
  Widget build(BuildContext context) {
    final invoices = ref.watch(invoicesProvider);
    final eligible =
        invoices.valueOrNull
            ?.where((invoice) => invoice.status == 'sent' || invoice.status == 'paid')
            .toList() ??
        const <CustomerInvoice>[];
    return Scaffold(
      appBar: AppBar(title: const Text('New sales return')),
      body: Form(
        key: _formKey,
        child: ListView(
          padding: const EdgeInsets.fromLTRB(16, 12, 16, 32),
          children: [
            invoices.when(
              loading: () => const AppLoading(),
              error: (error, _) => AppError(message: error.toString()),
              data: (items) {
                if (eligible.isEmpty) {
                  return const AppEmpty(
                    title: 'No eligible invoices',
                    message: 'Returns require a sent or paid customer invoice.',
                  );
                }
                return DropdownButtonFormField<String>(
                  value: _invoiceId,
                  decoration: const InputDecoration(
                    labelText: 'Invoice',
                    prefixIcon: Icon(Icons.receipt_long_outlined),
                  ),
                  items: [
                    for (final invoice in eligible)
                      DropdownMenuItem(
                        value: invoice.id,
                        child: Text(
                          '${invoice.number} · ${invoice.customerName}',
                          overflow: TextOverflow.ellipsis,
                        ),
                      ),
                  ],
                  onChanged: _busy ? null : _selectInvoice,
                  validator: (value) => value == null ? 'Select an invoice' : null,
                );
              },
            ),
            if (_loadingItems) const AppLoading(label: 'Loading invoice items...'),
            if (_invoiceItems.isNotEmpty) ...[
              const AppSectionTitle('Items to return'),
              for (final item in _invoiceItems)
                _ReturnItemEditor(
                  key: ValueKey(item['id']),
                  item: item,
                  selected: _quantities.containsKey(item['id'] as String),
                  quantity: _quantities[item['id'] as String] ?? 1,
                  reason: _reasons[item['id'] as String] ?? '',
                  onSelected: (selected) {
                    setState(() {
                      final id = item['id'] as String;
                      if (selected) {
                        _quantities[id] = 1;
                        _reasons[id] = '';
                      } else {
                        _quantities.remove(id);
                        _reasons.remove(id);
                      }
                    });
                  },
                  onQuantityChanged:
                      (value) => _quantities[item['id'] as String] =
                          MoneyUtils.parse(value),
                  onReasonChanged:
                      (value) => _reasons[item['id'] as String] = value,
                ),
            ],
            const SizedBox(height: 12),
            AppTextField(
              label: 'Additional notes (optional)',
              controller: _notes,
              prefixIcon: Icons.notes_outlined,
              minLines: 2,
              maxLines: 4,
            ),
            const SizedBox(height: 16),
            const Text(
              'Returns are saved as drafts. Approval records the decision only; '
              'it does not change invoice balances or inventory.',
            ),
            const SizedBox(height: 16),
            ElevatedButton(
              onPressed: _busy ? null : _save,
              child:
                  _busy
                      ? const SizedBox(
                        width: 22,
                        height: 22,
                        child: CircularProgressIndicator(
                          strokeWidth: 2,
                          color: Colors.white,
                        ),
                      )
                      : const Text('Save return draft'),
            ),
          ],
        ),
      ),
    );
  }
}

class _ReturnItemEditor extends StatelessWidget {
  const _ReturnItemEditor({
    super.key,
    required this.item,
    required this.selected,
    required this.quantity,
    required this.reason,
    required this.onSelected,
    required this.onQuantityChanged,
    required this.onReasonChanged,
  });

  final Map<String, dynamic> item;
  final bool selected;
  final double quantity;
  final String reason;
  final ValueChanged<bool> onSelected;
  final ValueChanged<String> onQuantityChanged;
  final ValueChanged<String> onReasonChanged;

  @override
  Widget build(BuildContext context) {
    final maxQuantity = (item['quantity'] as num).toDouble();
    return Card(
      child: Padding(
        padding: const EdgeInsets.all(12),
        child: Column(
          children: [
            CheckboxListTile(
              contentPadding: EdgeInsets.zero,
              value: selected,
              onChanged: (value) => onSelected(value ?? false),
              title: Text(item['product_name'] as String),
              subtitle: Text(
                'Invoiced $maxQuantity · ${MoneyUtils.format((item['line_total'] as num).toDouble())}',
              ),
            ),
            if (selected) ...[
              TextFormField(
                key: ValueKey('${item['id']}-quantity'),
                initialValue: quantity.toString(),
                keyboardType: const TextInputType.numberWithOptions(decimal: true),
                decoration: InputDecoration(labelText: 'Quantity (max $maxQuantity)'),
                onChanged: onQuantityChanged,
                validator: (value) {
                  final parsed = MoneyUtils.parse(value ?? '');
                  if (parsed <= 0 || parsed > maxQuantity) {
                    return 'Enter a quantity up to $maxQuantity';
                  }
                  return null;
                },
              ),
              TextFormField(
                key: ValueKey('${item['id']}-reason'),
                initialValue: reason,
                decoration: const InputDecoration(labelText: 'Reason'),
                onChanged: onReasonChanged,
                validator:
                    (value) =>
                        (value?.trim().isEmpty ?? true)
                            ? 'Enter a return reason'
                            : null,
              ),
            ],
          ],
        ),
      ),
    );
  }
}
