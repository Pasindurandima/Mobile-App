import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../core/utils/money.dart';
import '../../core/widgets/app_widgets.dart';
import '../../models/models.dart';
import '../../providers/app_providers.dart';

class PaymentsPage extends ConsumerWidget {
  const PaymentsPage({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final payments = ref.watch(paymentsProvider);
    return Scaffold(
      backgroundColor: Colors.transparent,
      floatingActionButton: FloatingActionButton(
        onPressed: () => _openForm(context, ref),
        child: const Icon(Icons.add),
      ),
      body: payments.when(
        loading: () => const AppLoading(),
        error:
            (error, _) => AppError(
              message: error.toString(),
              onRetry: () => ref.invalidate(paymentsProvider),
            ),
        data:
            (items) => RefreshIndicator(
              onRefresh: () async {
                ref.invalidate(paymentsProvider);
                await Future<void>.delayed(const Duration(milliseconds: 300));
              },
              child:
                  items.isEmpty
                      ? ListView(
                        children: [
                          SizedBox(
                            height: MediaQuery.sizeOf(context).height * 0.65,
                            child: const AppEmpty(
                              title: 'No payments',
                              message:
                                  'Record a payment to a supplier and allocate it.',
                            ),
                          ),
                        ],
                      )
                      : ListView(
                        padding: const EdgeInsets.all(16),
                        children: [
                          for (final payment in items)
                            Card(
                              child: ListTile(
                                leading: const CircleAvatar(
                                  child: Icon(Icons.payments_outlined),
                                ),
                                title: Text(payment.supplierName),
                                subtitle: Text(
                                  '${payment.method} · '
                                  '${MoneyUtils.formatDate(payment.date)}',
                                ),
                                trailing: Text(
                                  MoneyUtils.format(payment.amount),
                                  style: TextStyle(
                                    color:
                                        payment.status == 'reversed'
                                            ? Colors.grey
                                            : Colors.green,
                                    fontWeight: FontWeight.bold,
                                    decoration:
                                        payment.status == 'reversed'
                                            ? TextDecoration.lineThrough
                                            : null,
                                  ),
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
      builder: (_) => const PaymentForm(),
    );
    ref.invalidate(paymentsProvider);
    ref.invalidate(purchasesProvider);
    ref.invalidate(dashboardProvider);
  }
}

class PaymentForm extends ConsumerStatefulWidget {
  const PaymentForm({super.key});

  @override
  ConsumerState<PaymentForm> createState() => _PaymentFormState();
}

class _PaymentFormState extends ConsumerState<PaymentForm> {
  final _formKey = GlobalKey<FormState>();
  final _amount = TextEditingController();
  final _reference = TextEditingController();
  final _notes = TextEditingController();
  String? _supplierId;
  String _method = 'cash';
  String _mode = 'auto';
  final DateTime _date = DateTime.now();
  final List<AllocationDraft> _allocations = [];
  bool _busy = false;

  @override
  void dispose() {
    _amount.dispose();
    _reference.dispose();
    _notes.dispose();
    super.dispose();
  }

  Future<void> _save() async {
    if (!(_formKey.currentState?.validate() ?? false)) return;
    if (_supplierId == null) {
      ScaffoldMessenger.of(
        context,
      ).showSnackBar(const SnackBar(content: Text('Select a supplier')));
      return;
    }
    if (_mode == 'manual' &&
        (_allocations.isEmpty ||
            _allocations.any(
              (allocation) =>
                  allocation.purchaseId.isEmpty || allocation.amount <= 0,
            ))) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Complete manual allocations')),
      );
      return;
    }
    setState(() => _busy = true);
    try {
      final businessId = await ref.read(selectedBusinessProvider.future);
      await ref
          .read(repositoryProvider)
          .recordPayment(
            businessId: businessId!,
            supplierId: _supplierId!,
            amount: MoneyUtils.parse(_amount.text),
            method: _method,
            date: _date,
            reference:
                _reference.text.trim().isEmpty ? null : _reference.text.trim(),
            notes: _notes.text.trim().isEmpty ? null : _notes.text.trim(),
            mode: _mode,
            allocations: _mode == 'manual' ? _allocations : [],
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
    final purchases = ref.watch(purchasesProvider);
    final openPurchases =
        (purchases.value ?? [])
            .where(
              (purchase) =>
                  purchase.supplierId == _supplierId &&
                  purchase.outstanding > 0,
            )
            .toList();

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
                'Record supplier payment',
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
                      onChanged:
                          (value) => setState(() {
                            _supplierId = value;
                            _allocations.clear();
                          }),
                      validator:
                          (value) => value == null ? 'Select a supplier' : null,
                    ),
              ),
              const SizedBox(height: 12),
              AppTextField(
                label: 'Payment amount',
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
              DropdownButtonFormField<String>(
                value: _mode,
                decoration: const InputDecoration(labelText: 'Allocation'),
                items: const [
                  DropdownMenuItem(
                    value: 'auto',
                    child: Text('Automatic FIFO'),
                  ),
                  DropdownMenuItem(
                    value: 'manual',
                    child: Text('Manual allocation'),
                  ),
                  DropdownMenuItem(
                    value: 'none',
                    child: Text('Leave unallocated'),
                  ),
                ],
                onChanged: (value) => setState(() => _mode = value ?? 'auto'),
              ),
              if (_mode == 'manual') ...[
                const SizedBox(height: 14),
                AppSectionTitle('Manual allocations'),
                for (var i = 0; i < _allocations.length; i++)
                  _AllocationEditor(
                    key: ValueKey(i),
                    allocation: _allocations[i],
                    purchases: openPurchases,
                    onRemove: () => setState(() => _allocations.removeAt(i)),
                  ),
                OutlinedButton.icon(
                  onPressed:
                      openPurchases.isEmpty
                          ? null
                          : () => setState(
                            () => _allocations.add(
                              AllocationDraft(
                                purchaseId: openPurchases.first.id,
                                amount: 0,
                              ),
                            ),
                          ),
                  icon: const Icon(Icons.add),
                  label: const Text('Add allocation'),
                ),
              ],
              const SizedBox(height: 12),
              AppTextField(
                label: 'Reference (optional)',
                controller: _reference,
                prefixIcon: Icons.tag_outlined,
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
                        : const Text('Save payment'),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

class _AllocationEditor extends StatefulWidget {
  const _AllocationEditor({
    super.key,
    required this.allocation,
    required this.purchases,
    required this.onRemove,
  });

  final AllocationDraft allocation;
  final List<Purchase> purchases;
  final VoidCallback onRemove;

  @override
  State<_AllocationEditor> createState() => _AllocationEditorState();
}

class _AllocationEditorState extends State<_AllocationEditor> {
  @override
  Widget build(BuildContext context) {
    return Card(
      margin: const EdgeInsets.only(bottom: 10),
      child: Padding(
        padding: const EdgeInsets.all(12),
        child: Column(
          children: [
            DropdownButtonFormField<String>(
              value: widget.allocation.purchaseId,
              decoration: const InputDecoration(labelText: 'Purchase'),
              items: [
                for (final purchase in widget.purchases)
                  DropdownMenuItem(
                    value: purchase.id,
                    child: Text(
                      '${purchase.invoiceNumber} · '
                      '${MoneyUtils.format(purchase.outstanding)}',
                    ),
                  ),
              ],
              onChanged:
                  (value) => setState(
                    () => widget.allocation.purchaseId = value ?? '',
                  ),
            ),
            const SizedBox(height: 10),
            Row(
              children: [
                Expanded(
                  child: TextFormField(
                    initialValue:
                        widget.allocation.amount == 0
                            ? ''
                            : widget.allocation.amount.toString(),
                    decoration: const InputDecoration(labelText: 'Amount'),
                    keyboardType: const TextInputType.numberWithOptions(
                      decimal: true,
                    ),
                    onChanged:
                        (value) => setState(
                          () =>
                              widget.allocation.amount = MoneyUtils.parse(
                                value,
                              ),
                        ),
                  ),
                ),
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
