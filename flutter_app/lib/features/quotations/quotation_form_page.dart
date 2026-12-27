import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../core/utils/money.dart';
import '../../core/widgets/app_widgets.dart';
import '../../providers/app_providers.dart';
import 'quotation.dart';
import 'quotations_providers.dart';

class QuotationFormPage extends ConsumerStatefulWidget {
  const QuotationFormPage({super.key, this.quotation});

  final Quotation? quotation;

  @override
  ConsumerState<QuotationFormPage> createState() => _QuotationFormPageState();
}

class _QuotationFormPageState extends ConsumerState<QuotationFormPage> {
  final _formKey = GlobalKey<FormState>();
  late final TextEditingController _discount;
  late final TextEditingController _notes;
  late final List<QuotationItemDraft> _items;
  String? _customerId;
  late DateTime _date;
  DateTime? _validUntil;
  bool _busy = false;

  bool get _isEditing => widget.quotation != null;

  @override
  void initState() {
    super.initState();
    final quotation = widget.quotation;
    _discount = TextEditingController(
      text: quotation == null ? '0' : quotation.discount.toStringAsFixed(2),
    );
    _discount.addListener(_refreshTotals);
    _notes = TextEditingController(text: quotation?.notes ?? '');
    _customerId = quotation?.customerId;
    _date = DateTime.tryParse(quotation?.date ?? '') ?? DateTime.now();
    _validUntil = DateTime.tryParse(quotation?.validUntil ?? '');
    _items =
        quotation == null
            ? [QuotationItemDraft(name: '', quantity: 1, unitPrice: 0)]
            : quotation.items
                .map(
                  (item) => QuotationItemDraft(
                    name: item.name,
                    quantity: item.quantity,
                    unitPrice: item.unitPrice,
                  ),
                )
                .toList();
  }

  @override
  void dispose() {
    _discount.removeListener(_refreshTotals);
    _discount.dispose();
    _notes.dispose();
    super.dispose();
  }

  void _refreshTotals() {
    if (mounted) setState(() {});
  }

  Future<void> _pickDate({required bool validity}) async {
    final initial =
        validity ? (_validUntil ?? _date.add(const Duration(days: 30))) : _date;
    final picked = await showDatePicker(
      context: context,
      initialDate: initial,
      firstDate: DateTime(2020),
      lastDate: DateTime.now().add(const Duration(days: 3650)),
    );
    if (picked == null) return;
    setState(() {
      if (validity) {
        _validUntil = picked;
      } else {
        _date = picked;
        if (_validUntil != null && _validUntil!.isBefore(picked)) {
          _validUntil = picked;
        }
      }
    });
  }

  Future<void> _save() async {
    if (!(_formKey.currentState?.validate() ?? false)) return;
    if (_customerId == null) {
      _showMessage('Select a customer');
      return;
    }
    if (_items.any(
      (item) =>
          item.name.trim().isEmpty || item.quantity <= 0 || item.unitPrice <= 0,
    )) {
      _showMessage('Complete each item with a positive quantity and price');
      return;
    }
    setState(() => _busy = true);
    try {
      final repository = ref.read(quotationRepositoryProvider);
      final notes = _notes.text.trim();
      if (_isEditing) {
        await repository.updateQuotation(
          quotationId: widget.quotation!.id,
          customerId: _customerId!,
          date: MoneyUtils.isoDate(_date),
          validUntil:
              _validUntil == null ? null : MoneyUtils.isoDate(_validUntil!),
          discount: MoneyUtils.parse(_discount.text),
          notes: notes.isEmpty ? null : notes,
          items: _items,
        );
        ref.invalidate(quotationDetailProvider(widget.quotation!.id));
      } else {
        final businessId = await ref.read(selectedBusinessProvider.future);
        if (businessId == null) throw StateError('Select a business first');
        await repository.createQuotation(
          businessId: businessId,
          customerId: _customerId!,
          date: MoneyUtils.isoDate(_date),
          validUntil:
              _validUntil == null ? null : MoneyUtils.isoDate(_validUntil!),
          discount: MoneyUtils.parse(_discount.text),
          notes: notes.isEmpty ? null : notes,
          items: _items,
        );
      }
      if (mounted) Navigator.of(context).pop();
    } catch (error) {
      _showMessage(error.toString());
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  void _showMessage(String message) {
    ScaffoldMessenger.of(
      context,
    ).showSnackBar(SnackBar(content: Text(message)));
  }

  @override
  Widget build(BuildContext context) {
    final customers = ref.watch(quotationCustomersProvider);
    final subtotal = _items.fold<double>(0, (sum, item) => sum + item.total);
    final total = subtotal - MoneyUtils.parse(_discount.text);
    return Scaffold(
      appBar: AppBar(
        title: Text(_isEditing ? 'Edit quotation' : 'New quotation'),
      ),
      body: SafeArea(
        child: Form(
          key: _formKey,
          child: ListView(
            padding: const EdgeInsets.fromLTRB(16, 12, 16, 32),
            children: [
              customers.when(
                loading: () => const AppLoading(),
                error: (error, _) => AppError(message: error.toString()),
                data: (items) {
                  if (items.isEmpty) {
                    return const AppEmpty(
                      title: 'No customers available',
                      message: 'Add a customer before creating a quotation.',
                    );
                  }
                  return DropdownButtonFormField<String>(
                    initialValue: _customerId,
                    decoration: const InputDecoration(
                      labelText: 'Customer',
                      prefixIcon: Icon(Icons.person_outline),
                    ),
                    items: [
                      for (final customer in items)
                        DropdownMenuItem<String>(
                          value: customer['id'] as String,
                          child: Text(customer['customer_name'] as String),
                        ),
                    ],
                    onChanged: (value) => setState(() => _customerId = value),
                    validator:
                        (value) => value == null ? 'Select a customer' : null,
                  );
                },
              ),
              const SizedBox(height: 16),
              Row(
                children: [
                  Expanded(
                    child: OutlinedButton.icon(
                      onPressed: () => _pickDate(validity: false),
                      icon: const Icon(Icons.calendar_today_outlined),
                      label: Text('Quote ${MoneyUtils.isoDate(_date)}'),
                    ),
                  ),
                  const SizedBox(width: 8),
                  Expanded(
                    child: OutlinedButton.icon(
                      onPressed: () => _pickDate(validity: true),
                      icon: const Icon(Icons.event_outlined),
                      label: Text(
                        _validUntil == null
                            ? 'Set expiry'
                            : 'Until ${MoneyUtils.isoDate(_validUntil!)}',
                      ),
                    ),
                  ),
                ],
              ),
              if (_validUntil != null)
                Align(
                  alignment: Alignment.centerRight,
                  child: TextButton(
                    onPressed: () => setState(() => _validUntil = null),
                    child: const Text('Remove expiry date'),
                  ),
                ),
              const SizedBox(height: 8),
              const AppSectionTitle('Line items'),
              for (var index = 0; index < _items.length; index++)
                _QuotationItemEditor(
                  key: ObjectKey(_items[index]),
                  item: _items[index],
                  onChanged: () => setState(() {}),
                  onRemove:
                      _items.length == 1
                          ? null
                          : () => setState(() => _items.removeAt(index)),
                ),
              OutlinedButton.icon(
                onPressed:
                    () => setState(
                      () => _items.add(
                        QuotationItemDraft(name: '', quantity: 1, unitPrice: 0),
                      ),
                    ),
                icon: const Icon(Icons.add),
                label: const Text('Add line item'),
              ),
              const SizedBox(height: 16),
              AppTextField(
                label: 'Discount',
                controller: _discount,
                keyboardType: const TextInputType.numberWithOptions(
                  decimal: true,
                ),
                prefixIcon: Icons.discount_outlined,
                validator: (value) {
                  final discount = MoneyUtils.parse(value ?? '');
                  if (discount < 0) return 'Discount cannot be negative';
                  if (discount > subtotal) return 'Discount exceeds subtotal';
                  return null;
                },
                onSubmitted: (_) => setState(() {}),
              ),
              const SizedBox(height: 12),
              AppTextField(
                label: 'Notes (optional)',
                controller: _notes,
                prefixIcon: Icons.notes_outlined,
                minLines: 2,
                maxLines: 4,
              ),
              const SizedBox(height: 16),
              Text(
                'Subtotal  ${MoneyUtils.format(subtotal)}\n'
                'Discount  −${MoneyUtils.format(MoneyUtils.parse(_discount.text))}\n'
                'Total  ${MoneyUtils.format(total)}',
                textAlign: TextAlign.right,
                style: Theme.of(context).textTheme.titleMedium?.copyWith(
                  fontWeight: FontWeight.bold,
                  height: 1.6,
                ),
              ),
              const SizedBox(height: 16),
              ElevatedButton(
                onPressed: _busy ? null : _save,
                child:
                    _busy
                        ? const SizedBox(
                          height: 22,
                          width: 22,
                          child: CircularProgressIndicator(
                            strokeWidth: 2,
                            color: Colors.white,
                          ),
                        )
                        : Text(
                          _isEditing ? 'Save changes' : 'Create quotation',
                        ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

class _QuotationItemEditor extends StatelessWidget {
  const _QuotationItemEditor({
    super.key,
    required this.item,
    required this.onChanged,
    this.onRemove,
  });

  final QuotationItemDraft item;
  final VoidCallback onChanged;
  final VoidCallback? onRemove;

  @override
  Widget build(BuildContext context) {
    return Card(
      margin: const EdgeInsets.only(bottom: 10),
      child: Padding(
        padding: const EdgeInsets.all(12),
        child: Column(
          children: [
            TextFormField(
              initialValue: item.name,
              decoration: const InputDecoration(labelText: 'Description'),
              onChanged: (value) {
                item.name = value;
                onChanged();
              },
              validator:
                  (value) =>
                      (value?.trim().isEmpty ?? true)
                          ? 'Description is required'
                          : null,
            ),
            const SizedBox(height: 8),
            Row(
              children: [
                Expanded(
                  child: TextFormField(
                    initialValue: item.quantity.toString(),
                    decoration: const InputDecoration(labelText: 'Quantity'),
                    keyboardType: const TextInputType.numberWithOptions(
                      decimal: true,
                    ),
                    onChanged: (value) {
                      item.quantity = MoneyUtils.parse(value);
                      onChanged();
                    },
                    validator:
                        (value) =>
                            MoneyUtils.parse(value ?? '') <= 0
                                ? 'Enter quantity'
                                : null,
                  ),
                ),
                const SizedBox(width: 10),
                Expanded(
                  child: TextFormField(
                    initialValue:
                        item.unitPrice == 0 ? '' : item.unitPrice.toString(),
                    decoration: const InputDecoration(labelText: 'Unit price'),
                    keyboardType: const TextInputType.numberWithOptions(
                      decimal: true,
                    ),
                    onChanged: (value) {
                      item.unitPrice = MoneyUtils.parse(value);
                      onChanged();
                    },
                    validator:
                        (value) =>
                            MoneyUtils.parse(value ?? '') <= 0
                                ? 'Enter price'
                                : null,
                  ),
                ),
                if (onRemove != null)
                  IconButton(
                    tooltip: 'Remove line item',
                    onPressed: onRemove,
                    icon: const Icon(Icons.delete_outline),
                  ),
              ],
            ),
          ],
        ),
      ),
    );
  }
}
