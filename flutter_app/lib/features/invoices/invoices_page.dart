import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../core/utils/money.dart';
import '../../core/widgets/app_widgets.dart';
import '../../models/models.dart';
import '../../providers/app_providers.dart';

class InvoicesPage extends ConsumerWidget {
  const InvoicesPage({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final invoices = ref.watch(invoicesProvider);
    return Scaffold(
      backgroundColor: Colors.transparent,
      floatingActionButton: FloatingActionButton(
        onPressed: () => _openForm(context, ref),
        child: const Icon(Icons.add),
      ),
      body: invoices.when(
        loading: () => const AppLoading(),
        error:
            (error, _) => AppError(
              message: error.toString(),
              onRetry: () => ref.invalidate(invoicesProvider),
            ),
        data:
            (items) => RefreshIndicator(
              onRefresh: () async {
                ref.invalidate(invoicesProvider);
                await Future<void>.delayed(const Duration(milliseconds: 300));
              },
              child:
                  items.isEmpty
                      ? ListView(
                        children: [
                          SizedBox(
                            height: MediaQuery.sizeOf(context).height * 0.65,
                            child: const AppEmpty(
                              title: 'No invoices',
                              message:
                                  'Create a customer invoice to track receivables.',
                            ),
                          ),
                        ],
                      )
                      : ListView(
                        padding: const EdgeInsets.all(16),
                        children: [
                          for (final invoice in items)
                            Card(
                              child: ListTile(
                                leading: const CircleAvatar(
                                  child: Icon(Icons.receipt_outlined),
                                ),
                                title: Text(invoice.customerName),
                                subtitle: Text(
                                  '${invoice.number} · '
                                  '${MoneyUtils.formatDate(invoice.date)}',
                                ),
                                trailing: Column(
                                  mainAxisAlignment: MainAxisAlignment.center,
                                  crossAxisAlignment: CrossAxisAlignment.end,
                                  children: [
                                    Text(
                                      MoneyUtils.format(invoice.total),
                                      style: const TextStyle(
                                        fontWeight: FontWeight.bold,
                                      ),
                                    ),
                                    Text(
                                      invoice.outstanding <= 0
                                          ? 'Paid'
                                          : 'Owing '
                                              '${MoneyUtils.format(invoice.outstanding)}',
                                      style: TextStyle(
                                        color:
                                            invoice.outstanding <= 0
                                                ? Colors.green
                                                : Colors.orange,
                                        fontSize: 12,
                                      ),
                                    ),
                                  ],
                                ),
                                onTap:
                                    invoice.outstanding > 0
                                        ? () =>
                                            _openPayment(context, ref, invoice)
                                        : null,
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
      builder: (_) => const InvoiceForm(),
    );
    ref.invalidate(invoicesProvider);
    ref.invalidate(dashboardProvider);
  }

  Future<void> _openPayment(
    BuildContext context,
    WidgetRef ref,
    CustomerInvoice invoice,
  ) async {
    await showModalBottomSheet<void>(
      context: context,
      isScrollControlled: true,
      builder: (_) => InvoicePaymentForm(invoice: invoice),
    );
    ref.invalidate(invoicesProvider);
    ref.invalidate(dashboardProvider);
  }
}

class InvoiceForm extends ConsumerStatefulWidget {
  const InvoiceForm({super.key});

  @override
  ConsumerState<InvoiceForm> createState() => _InvoiceFormState();
}

class _InvoiceFormState extends ConsumerState<InvoiceForm> {
  final _formKey = GlobalKey<FormState>();
  final _discount = TextEditingController();
  final _notes = TextEditingController();
  String? _customerId;
  DateTime _date = DateTime.now();
  DateTime _due = DateTime.now().add(const Duration(days: 30));
  final List<PurchaseItemDraft> _items = [
    PurchaseItemDraft(name: '', quantity: 1, price: 0),
  ];
  bool _busy = false;

  @override
  void dispose() {
    _discount.dispose();
    _notes.dispose();
    super.dispose();
  }

  Future<void> _pickDate(bool due) async {
    final picked = await showDatePicker(
      context: context,
      initialDate: due ? _due : _date,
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
    if (_customerId == null) {
      ScaffoldMessenger.of(
        context,
      ).showSnackBar(const SnackBar(content: Text('Select a customer')));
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
          .createInvoice(
            businessId: businessId!,
            customerId: _customerId!,
            date: MoneyUtils.isoDate(_date),
            dueDate: MoneyUtils.isoDate(_due),
            discount: MoneyUtils.parse(_discount.text),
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
    final customers = ref.watch(customersProvider);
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
                'New customer invoice',
                style: Theme.of(context).textTheme.titleLarge,
              ),
              const SizedBox(height: 14),
              customers.when(
                loading: () => const AppLoading(),
                error: (error, _) => AppError(message: error.toString()),
                data:
                    (items) => DropdownButtonFormField<String>(
                      value: _customerId,
                      decoration: const InputDecoration(labelText: 'Customer'),
                      items: [
                        for (final customer in items)
                          DropdownMenuItem(
                            value: customer.id,
                            child: Text(customer.name),
                          ),
                      ],
                      onChanged: (value) => setState(() => _customerId = value),
                      validator:
                          (value) => value == null ? 'Select a customer' : null,
                    ),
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
                      label: Text(MoneyUtils.isoDate(_due)),
                    ),
                  ),
                ],
              ),
              const SizedBox(height: 16),
              AppSectionTitle('Items'),
              for (var i = 0; i < _items.length; i++)
                _InvoiceItemEditor(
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
                label: 'Whole invoice discount',
                controller: _discount,
                keyboardType: const TextInputType.numberWithOptions(
                  decimal: true,
                ),
                prefixIcon: Icons.discount_outlined,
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
                'Total ${MoneyUtils.format(_items.fold<double>(0, (sum, item) => sum + item.total) - MoneyUtils.parse(_discount.text))}',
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
                        : const Text('Save invoice'),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

class _InvoiceItemEditor extends StatefulWidget {
  const _InvoiceItemEditor({super.key, required this.item, this.onRemove});

  final PurchaseItemDraft item;
  final VoidCallback? onRemove;

  @override
  State<_InvoiceItemEditor> createState() => _InvoiceItemEditorState();
}

class _InvoiceItemEditorState extends State<_InvoiceItemEditor> {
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

class InvoicePaymentForm extends ConsumerStatefulWidget {
  const InvoicePaymentForm({super.key, required this.invoice});

  final CustomerInvoice invoice;

  @override
  ConsumerState<InvoicePaymentForm> createState() => _InvoicePaymentFormState();
}

class _InvoicePaymentFormState extends ConsumerState<InvoicePaymentForm> {
  final _formKey = GlobalKey<FormState>();
  final _amount = TextEditingController();
  final _reference = TextEditingController();
  String _method = 'cash';
  bool _busy = false;

  @override
  void dispose() {
    _amount.dispose();
    _reference.dispose();
    super.dispose();
  }

  Future<void> _save() async {
    if (!(_formKey.currentState?.validate() ?? false)) return;
    setState(() => _busy = true);
    try {
      await ref
          .read(repositoryProvider)
          .recordInvoicePayment(
            invoiceId: widget.invoice.id,
            amount: MoneyUtils.parse(_amount.text),
            method: _method,
            date: MoneyUtils.isoDate(DateTime.now()),
            reference:
                _reference.text.trim().isEmpty ? null : _reference.text.trim(),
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
    return Padding(
      padding: EdgeInsets.only(
        left: 20,
        right: 20,
        top: 20,
        bottom: MediaQuery.viewInsetsOf(context).bottom + 20,
      ),
      child: Form(
        key: _formKey,
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Text(
              'Record customer payment',
              style: Theme.of(context).textTheme.titleLarge,
            ),
            const SizedBox(height: 6),
            Text(
              'Outstanding ${MoneyUtils.format(widget.invoice.outstanding)}',
            ),
            const SizedBox(height: 14),
            AppTextField(
              label: 'Amount received',
              controller: _amount,
              keyboardType: const TextInputType.numberWithOptions(
                decimal: true,
              ),
              prefixIcon: Icons.payments_outlined,
              validator:
                  (value) =>
                      MoneyUtils.parse(value ?? '') <= 0
                          ? 'Enter an amount'
                          : null,
            ),
            const SizedBox(height: 12),
            DropdownButtonFormField<String>(
              value: _method,
              decoration: const InputDecoration(labelText: 'Payment method'),
              items: const [
                DropdownMenuItem(value: 'cash', child: Text('Cash')),
                DropdownMenuItem(
                  value: 'bank_transfer',
                  child: Text('Bank transfer'),
                ),
                DropdownMenuItem(value: 'cheque', child: Text('Cheque')),
                DropdownMenuItem(value: 'card', child: Text('Card')),
                DropdownMenuItem(value: 'other', child: Text('Other')),
              ],
              onChanged: (value) => setState(() => _method = value ?? 'cash'),
            ),
            const SizedBox(height: 12),
            AppTextField(
              label: 'Reference (optional)',
              controller: _reference,
              prefixIcon: Icons.tag_outlined,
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
                      : const Text('Record payment'),
            ),
          ],
        ),
      ),
    );
  }
}
