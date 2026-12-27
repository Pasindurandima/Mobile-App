import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../core/utils/money.dart';
import '../../core/widgets/app_widgets.dart';
import '../../models/models.dart';
import '../../providers/app_providers.dart';

class PurchasesPage extends ConsumerWidget {
  const PurchasesPage({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final purchases = ref.watch(purchasesProvider);
    return Scaffold(
      backgroundColor: Colors.transparent,
      floatingActionButton: FloatingActionButton(
        onPressed: () => _openForm(context, ref),
        child: const Icon(Icons.add),
      ),
      body: purchases.when(
        loading: () => const AppLoading(),
        error:
            (error, _) => AppError(
              message: error.toString(),
              onRetry: () => ref.invalidate(purchasesProvider),
            ),
        data:
            (items) => RefreshIndicator(
              onRefresh: () async {
                ref.invalidate(purchasesProvider);
                await Future<void>.delayed(const Duration(milliseconds: 300));
              },
              child:
                  items.isEmpty
                      ? ListView(
                        children: [
                          SizedBox(
                            height: MediaQuery.sizeOf(context).height * 0.65,
                            child: const AppEmpty(
                              title: 'No purchases',
                              message:
                                  'Create a supplier credit purchase to track what you owe.',
                            ),
                          ),
                        ],
                      )
                      : ListView(
                        padding: const EdgeInsets.all(16),
                        children: [
                          for (final purchase in items)
                            Card(
                              child: ListTile(
                                leading: const CircleAvatar(
                                  child: Icon(Icons.receipt_long_outlined),
                                ),
                                title: Text(purchase.supplierName),
                                subtitle: Text(
                                  '${purchase.invoiceNumber} · '
                                  '${MoneyUtils.formatDate(purchase.purchaseDate)}',
                                ),
                                trailing: Column(
                                  mainAxisAlignment: MainAxisAlignment.center,
                                  crossAxisAlignment: CrossAxisAlignment.end,
                                  children: [
                                    Text(
                                      MoneyUtils.format(purchase.total),
                                      style: const TextStyle(
                                        fontWeight: FontWeight.bold,
                                      ),
                                    ),
                                    Text(
                                      purchase.outstanding <= 0
                                          ? 'Paid'
                                          : 'Owing '
                                              '${MoneyUtils.format(purchase.outstanding)}',
                                      style: TextStyle(
                                        color:
                                            purchase.outstanding <= 0
                                                ? Colors.green
                                                : Colors.red,
                                        fontSize: 12,
                                      ),
                                    ),
                                  ],
                                ),
                              ),
                            ),
                        ],
                      ),
            ),
      ),
    );
  }

  Future<void> _openForm(BuildContext context, WidgetRef ref) async {
    await showModalBottomSheet<void>(
      context: context,
      isScrollControlled: true,
      builder: (_) => const PurchaseForm(),
    );
    ref.invalidate(purchasesProvider);
    ref.invalidate(productsProvider);
    ref.invalidate(dashboardProvider);
  }
}

class PurchaseForm extends ConsumerStatefulWidget {
  const PurchaseForm({super.key});

  @override
  ConsumerState<PurchaseForm> createState() => _PurchaseFormState();
}

class _PurchaseFormState extends ConsumerState<PurchaseForm> {
  final _formKey = GlobalKey<FormState>();
  final _invoice = TextEditingController();
  final _notes = TextEditingController();
  String? _supplierId;
  DateTime _date = DateTime.now();
  DateTime? _due;
  final List<PurchaseItemDraft> _items = [
    PurchaseItemDraft(name: '', quantity: 1, price: 0),
  ];
  bool _busy = false;

  @override
  void dispose() {
    _invoice.dispose();
    _notes.dispose();
    super.dispose();
  }

  Future<void> _pickDate(bool due) async {
    final picked = await showDatePicker(
      context: context,
      initialDate: due ? (_due ?? _date) : _date,
      firstDate: DateTime(2020),
      lastDate: DateTime.now().add(const Duration(days: 3650)),
    );
    if (picked == null) return;
    setState(() {
      if (due) {
        _due = picked;
      } else {
        _date = picked;
      }
    });
  }

  Future<void> _save() async {
    if (!(_formKey.currentState?.validate() ?? false)) return;
    if (_supplierId == null) {
      ScaffoldMessenger.of(
        context,
      ).showSnackBar(const SnackBar(content: Text('Select a supplier')));
      return;
    }
    if (_items.any(
      (item) =>
          item.name.trim().isEmpty || item.quantity <= 0 || item.price <= 0,
    )) {
      ScaffoldMessenger.of(
        context,
      ).showSnackBar(const SnackBar(content: Text('Complete every item')));
      return;
    }
    setState(() => _busy = true);
    try {
      final businessId = await ref.read(selectedBusinessProvider.future);
      await ref
          .read(repositoryProvider)
          .createPurchase(
            businessId: businessId!,
            supplierId: _supplierId!,
            invoiceNumber: _invoice.text.trim(),
            date: MoneyUtils.isoDate(_date),
            dueDate: _due == null ? null : MoneyUtils.isoDate(_due!),
            notes: _notes.text.trim().isEmpty ? null : _notes.text.trim(),
            items: _items,
          );
      if (mounted) Navigator.pop(context);
    } catch (error) {
      if (mounted) {
        ScaffoldMessenger.of(
          context,
        ).showSnackBar(SnackBar(content: Text(error.toString())));
      }
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final suppliers = ref.watch(suppliersProvider);
    return Padding(
      padding: EdgeInsets.only(
        left: 20,
        right: 20,
        top: 20,
        bottom: MediaQuery.viewInsetsOf(context).bottom + 20,
      ),
      child: Form(
        key: _formKey,
        child: SingleChildScrollView(
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Text(
                'New supplier purchase',
                style: Theme.of(context).textTheme.titleLarge,
              ),
              const SizedBox(height: 14),
              suppliers.when(
                loading: () => const AppLoading(),
                error: (error, _) => AppError(message: error.toString()),
                data:
                    (items) => DropdownButtonFormField<String>(
                      value: _supplierId,
                      decoration: const InputDecoration(labelText: 'Supplier'),
                      items: [
                        for (final supplier in items)
                          DropdownMenuItem(
                            value: supplier.id,
                            child: Text(supplier.name),
                          ),
                      ],
                      onChanged: (value) => setState(() => _supplierId = value),
                      validator:
                          (value) => value == null ? 'Select a supplier' : null,
                    ),
              ),
              const SizedBox(height: 12),
              AppTextField(
                label: 'Purchase / bill number',
                controller: _invoice,
                prefixIcon: Icons.receipt_long_outlined,
                validator:
                    (value) =>
                        (value?.trim().isEmpty ?? true)
                            ? 'Enter an invoice number'
                            : null,
              ),
              const SizedBox(height: 12),
              Row(
                children: [
                  Expanded(
                    child: OutlinedButton.icon(
                      onPressed: () => _pickDate(false),
                      icon: const Icon(Icons.calendar_today_outlined),
                      label: Text(MoneyUtils.isoDate(_date)),
                    ),
                  ),
                  const SizedBox(width: 10),
                  Expanded(
                    child: OutlinedButton.icon(
                      onPressed: () => _pickDate(true),
                      icon: const Icon(Icons.event_outlined),
                      label: Text(
                        _due == null ? 'Due date' : MoneyUtils.isoDate(_due!),
                      ),
                    ),
                  ),
                ],
              ),
              const SizedBox(height: 16),
              AppSectionTitle('Items'),
              for (var i = 0; i < _items.length; i++)
                _PurchaseItemEditor(
                  key: ValueKey(i),
                  item: _items[i],
                  onRemove:
                      _items.length == 1
                          ? null
                          : () => setState(() => _items.removeAt(i)),
                ),
              OutlinedButton.icon(
                onPressed:
                    () => setState(
                      () => _items.add(
                        PurchaseItemDraft(name: '', quantity: 1, price: 0),
                      ),
                    ),
                icon: const Icon(Icons.add),
                label: const Text('Add item'),
              ),
              const SizedBox(height: 12),
              AppTextField(
                label: 'Notes (optional)',
                controller: _notes,
                prefixIcon: Icons.notes_outlined,
                minLines: 2,
                maxLines: 3,
              ),
              const SizedBox(height: 16),
              Text(
                'Total ${MoneyUtils.format(_items.fold(0, (sum, item) => sum + item.total))}',
                textAlign: TextAlign.right,
                style: Theme.of(
                  context,
                ).textTheme.titleMedium?.copyWith(fontWeight: FontWeight.bold),
              ),
              const SizedBox(height: 12),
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
                        : const Text('Save purchase'),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

class _PurchaseItemEditor extends StatefulWidget {
  const _PurchaseItemEditor({super.key, required this.item, this.onRemove});

  final PurchaseItemDraft item;
  final VoidCallback? onRemove;

  @override
  State<_PurchaseItemEditor> createState() => _PurchaseItemEditorState();
}

class _PurchaseItemEditorState extends State<_PurchaseItemEditor> {
  @override
  Widget build(BuildContext context) {
    return Card(
      margin: const EdgeInsets.only(bottom: 10),
      child: Padding(
        padding: const EdgeInsets.all(12),
        child: Column(
          children: [
            TextFormField(
              initialValue: widget.item.name,
              decoration: const InputDecoration(labelText: 'Product name'),
              onChanged: (value) => widget.item.name = value,
              validator:
                  (value) =>
                      (value?.trim().isEmpty ?? true) ? 'Required' : null,
            ),
            const SizedBox(height: 10),
            Row(
              children: [
                Expanded(
                  child: TextFormField(
                    initialValue: widget.item.quantity.toString(),
                    decoration: const InputDecoration(labelText: 'Quantity'),
                    keyboardType: const TextInputType.numberWithOptions(
                      decimal: true,
                    ),
                    onChanged:
                        (value) => setState(
                          () => widget.item.quantity = MoneyUtils.parse(value),
                        ),
                  ),
                ),
                const SizedBox(width: 10),
                Expanded(
                  child: TextFormField(
                    initialValue: widget.item.price.toString(),
                    decoration: const InputDecoration(labelText: 'Unit price'),
                    keyboardType: const TextInputType.numberWithOptions(
                      decimal: true,
                    ),
                    onChanged:
                        (value) => setState(
                          () => widget.item.price = MoneyUtils.parse(value),
                        ),
                  ),
                ),
                if (widget.onRemove != null)
                  IconButton(
                    onPressed: widget.onRemove,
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
