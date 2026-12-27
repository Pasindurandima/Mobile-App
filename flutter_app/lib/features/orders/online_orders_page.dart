import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:supabase_flutter/supabase_flutter.dart';

import '../../core/utils/money.dart';
import '../../core/widgets/app_widgets.dart';
import '../../providers/app_providers.dart';
import '../inventory/inventory_providers.dart';
import 'orders_providers.dart';

class OnlineOrdersPage extends ConsumerWidget {
  const OnlineOrdersPage({super.key});

  Future<void> _create(BuildContext context, WidgetRef ref) async {
    final created = await showModalBottomSheet<bool>(
      context: context,
      isScrollControlled: true,
      builder: (_) => const OnlineOrderForm(),
    );
    if (created == true) ref.invalidate(onlineOrdersProvider);
  }

  Future<void> _setStatus(
    BuildContext context,
    WidgetRef ref,
    Map<String, dynamic> order,
    String status,
  ) async {
    try {
      await Supabase.instance.client.rpc(
        'set_online_order_status',
        params: {
          'p_order': order['id'],
          'p_status': status,
        },
      );
      ref.invalidate(onlineOrdersProvider);
      ref.invalidate(inventoryProductsProvider);
      if (context.mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text('Order ${order['order_number']} updated.')),
        );
      }
    } catch (error) {
      if (context.mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text('Could not update order: $error')),
        );
      }
    }
  }

  Color _statusColor(BuildContext context, String status) => switch (status) {
    'fulfilled' => Colors.green,
    'cancelled' => Theme.of(context).colorScheme.error,
    'confirmed' => Colors.blue,
    _ => Colors.orange,
  };

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final orders = ref.watch(onlineOrdersProvider);
    return Scaffold(
      backgroundColor: Colors.transparent,
      floatingActionButton: FloatingActionButton.extended(
        onPressed: () => _create(context, ref),
        icon: const Icon(Icons.add),
        label: const Text('New order'),
      ),
      body: orders.when(
        loading: () => const AppLoading(label: 'Loading online orders...'),
        error:
            (error, _) => AppError(
              message: error.toString(),
              onRetry: () => ref.invalidate(onlineOrdersProvider),
            ),
        data:
            (items) => RefreshIndicator(
              onRefresh: () async {
                ref.invalidate(onlineOrdersProvider);
                await ref.read(onlineOrdersProvider.future);
              },
              child:
                  items.isEmpty
                      ? ListView(
                        children: [
                          SizedBox(
                            height: MediaQuery.sizeOf(context).height * 0.65,
                            child: const AppEmpty(
                              title: 'No online orders',
                              message:
                                  'Create an order to track customer requests and fulfillment.',
                            ),
                          ),
                        ],
                      )
                      : ListView(
                        padding: const EdgeInsets.fromLTRB(16, 16, 16, 88),
                        children: [
                          for (final order in items)
                            Card(
                              margin: const EdgeInsets.only(bottom: 10),
                              child: ListTile(
                                leading: const CircleAvatar(
                                  child: Icon(Icons.shopping_bag_outlined),
                                ),
                                title: Text(order['customer_name'] as String),
                                subtitle: Text(
                                  '${order['order_number']} · '
                                  '${(order['online_order_items'] as List).length} item(s)\n'
                                  '${MoneyUtils.formatDate(order['created_at'] as String)}',
                                ),
                                isThreeLine: true,
                                trailing: Column(
                                  mainAxisAlignment: MainAxisAlignment.center,
                                  crossAxisAlignment: CrossAxisAlignment.end,
                                  children: [
                                    Text(
                                      MoneyUtils.format(
                                        (order['total_amount'] as num).toDouble(),
                                      ),
                                      style: const TextStyle(
                                        fontWeight: FontWeight.bold,
                                      ),
                                    ),
                                    Text(
                                      (order['status'] as String).toUpperCase(),
                                      style: TextStyle(
                                        color: _statusColor(
                                          context,
                                          order['status'] as String,
                                        ),
                                        fontSize: 11,
                                        fontWeight: FontWeight.w700,
                                      ),
                                    ),
                                  ],
                                ),
                                onTap:
                                    () => showModalBottomSheet<void>(
                                      context: context,
                                      isScrollControlled: true,
                                      builder:
                                          (_) => _OrderDetails(
                                            order: order,
                                            onStatus: (value) => _setStatus(
                                              context,
                                              ref,
                                              order,
                                              value,
                                            ),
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
}

class _OrderDetails extends StatelessWidget {
  const _OrderDetails({required this.order, required this.onStatus});

  final Map<String, dynamic> order;
  final ValueChanged<String> onStatus;

  @override
  Widget build(BuildContext context) {
    final status = order['status'] as String;
    final items = (order['online_order_items'] as List)
        .map((row) => Map<String, dynamic>.from(row as Map));
    return SafeArea(
      child: Padding(
        padding: EdgeInsets.fromLTRB(
          20,
          20,
          20,
          MediaQuery.viewInsetsOf(context).bottom + 20,
        ),
        child: SingleChildScrollView(
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Text(
                'Order ${order['order_number']}',
                style: Theme.of(context).textTheme.titleLarge,
              ),
              const SizedBox(height: 4),
              Text(
                '${order['customer_name']} · ${order['customer_phone'] ?? 'No phone'}',
              ),
              if (order['customer_email'] != null)
                Text(order['customer_email'] as String),
              const AppSectionTitle('Items'),
              for (final item in items)
                ListTile(
                  contentPadding: EdgeInsets.zero,
                  title: Text(item['product_name'] as String),
                  subtitle: Text(
                    '${(item['quantity'] as num).toString()} × '
                    '${MoneyUtils.format((item['unit_price'] as num).toDouble())}',
                  ),
                  trailing: Text(
                    MoneyUtils.format((item['line_total'] as num).toDouble()),
                  ),
                ),
              if ((order['notes'] as String?)?.isNotEmpty ?? false)
                Text('Notes: ${order['notes']}'),
              const Divider(),
              Text(
                'Total ${MoneyUtils.format((order['total_amount'] as num).toDouble())}',
                textAlign: TextAlign.right,
                style: Theme.of(context).textTheme.titleMedium,
              ),
              const SizedBox(height: 12),
              if (status == 'pending')
                FilledButton(
                  onPressed: () {
                    Navigator.pop(context);
                    onStatus('confirmed');
                  },
                  child: const Text('Confirm order'),
                ),
              if (status == 'confirmed')
                FilledButton.icon(
                  onPressed: () {
                    Navigator.pop(context);
                    onStatus('fulfilled');
                  },
                  icon: const Icon(Icons.inventory_2_outlined),
                  label: const Text('Fulfill and deduct stock'),
                ),
              if (status == 'pending' || status == 'confirmed')
                TextButton(
                  onPressed: () {
                    Navigator.pop(context);
                    onStatus('cancelled');
                  },
                  child: const Text('Cancel order'),
                ),
            ],
          ),
        ),
      ),
    );
  }
}

class OnlineOrderForm extends ConsumerStatefulWidget {
  const OnlineOrderForm({super.key});

  @override
  ConsumerState<OnlineOrderForm> createState() => _OnlineOrderFormState();
}

class _OnlineOrderFormState extends ConsumerState<OnlineOrderForm> {
  final _formKey = GlobalKey<FormState>();
  final _customer = TextEditingController();
  final _phone = TextEditingController();
  final _email = TextEditingController();
  final _notes = TextEditingController();
  final List<_OrderLineDraft> _lines = [_OrderLineDraft()];
  bool _busy = false;

  @override
  void dispose() {
    _customer.dispose();
    _phone.dispose();
    _email.dispose();
    _notes.dispose();
    super.dispose();
  }

  Future<void> _save(List<Map<String, dynamic>> products) async {
    if (!(_formKey.currentState?.validate() ?? false)) return;
    if (_lines.any((line) => line.productId == null || line.quantity <= 0)) {
      _notice('Select a product and enter a positive quantity for every line.');
      return;
    }
    if (_lines.map((line) => line.productId).toSet().length != _lines.length) {
      _notice('Each product can appear only once in an order.');
      return;
    }
    setState(() => _busy = true);
    try {
      final businessId = await ref.read(selectedBusinessProvider.future);
      if (businessId == null) throw StateError('Select a business first.');
      await Supabase.instance.client.rpc(
        'create_online_order',
        params: {
          'p_business': businessId,
          'p_customer_name': _customer.text.trim(),
          'p_customer_phone': _optional(_phone.text),
          'p_customer_email': _optional(_email.text),
          'p_notes': _optional(_notes.text),
          'p_items':
              _lines
                  .map(
                    (line) => {
                      'product_id': line.productId,
                      'quantity': line.quantity,
                    },
                  )
                  .toList(),
        },
      );
      if (mounted) Navigator.pop(context, true);
    } catch (error) {
      if (mounted) _notice('Could not create order: $error');
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  String? _optional(String value) =>
      value.trim().isEmpty ? null : value.trim();

  void _notice(String message) {
    ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(message)));
  }

  @override
  Widget build(BuildContext context) {
    final inventory = ref.watch(inventoryProductsProvider);
    return Padding(
      padding: EdgeInsets.fromLTRB(
        20,
        20,
        20,
        MediaQuery.viewInsetsOf(context).bottom + 20,
      ),
      child: Form(
        key: _formKey,
        child: SingleChildScrollView(
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Text('New online order', style: Theme.of(context).textTheme.titleLarge),
              const SizedBox(height: 12),
              TextFormField(
                controller: _customer,
                textCapitalization: TextCapitalization.words,
                decoration: const InputDecoration(labelText: 'Customer name'),
                validator:
                    (value) =>
                        (value?.trim().isEmpty ?? true)
                            ? 'Enter the customer name'
                            : null,
              ),
              const SizedBox(height: 10),
              TextFormField(
                controller: _phone,
                keyboardType: TextInputType.phone,
                decoration: const InputDecoration(labelText: 'Phone (optional)'),
              ),
              const SizedBox(height: 10),
              TextFormField(
                controller: _email,
                keyboardType: TextInputType.emailAddress,
                decoration: const InputDecoration(labelText: 'Email (optional)'),
                validator: (value) {
                  final email = value?.trim() ?? '';
                  if (email.isNotEmpty &&
                      !RegExp(r'^[^@\s]+@[^@\s]+\.[^@\s]+$').hasMatch(email)) {
                    return 'Enter a valid email';
                  }
                  return null;
                },
              ),
              const AppSectionTitle('Order items'),
              inventory.when(
                loading: () => const AppLoading(),
                error: (error, _) => AppError(message: error.toString()),
                data: (products) {
                  final sellable = products
                      .where(
                        (product) =>
                            product['is_active'] == true &&
                            product['selling_price'] != null &&
                            (product['selling_price'] as num) > 0,
                      )
                      .toList();
                  if (sellable.isEmpty) {
                    return const Text(
                      'Add an active product with a selling price to create an order.',
                    );
                  }
                  return Column(
                    children: [
                      for (var i = 0; i < _lines.length; i++)
                        _OrderLineEditor(
                          key: ValueKey(i),
                          products: sellable,
                          line: _lines[i],
                          onRemove:
                              _lines.length == 1
                                  ? null
                                  : () => setState(() => _lines.removeAt(i)),
                        ),
                      OutlinedButton.icon(
                        onPressed: () => setState(() => _lines.add(_OrderLineDraft())),
                        icon: const Icon(Icons.add),
                        label: const Text('Add item'),
                      ),
                      const SizedBox(height: 8),
                      Align(
                        alignment: Alignment.centerRight,
                        child: Text(
                          'Estimated total ${MoneyUtils.format(_lines.fold<double>(0, (total, line) {
                            final product = sellable.where((p) => p['product_id'] == line.productId);
                            if (product.isEmpty) return total;
                            return total + ((product.first['selling_price'] as num).toDouble() * line.quantity);
                          }))}',
                          style: Theme.of(context).textTheme.titleMedium,
                        ),
                      ),
                      const SizedBox(height: 10),
                      TextFormField(
                        controller: _notes,
                        maxLines: 2,
                        decoration: const InputDecoration(labelText: 'Notes (optional)'),
                      ),
                      const SizedBox(height: 12),
                      ElevatedButton(
                        onPressed: _busy ? null : () => _save(sellable),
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
                                : const Text('Create pending order'),
                      ),
                    ],
                  );
                },
              ),
            ],
          ),
        ),
      ),
    );
  }
}

class _OrderLineDraft {
  String? productId;
  double quantity = 1;
}

class _OrderLineEditor extends StatefulWidget {
  const _OrderLineEditor({
    super.key,
    required this.products,
    required this.line,
    this.onRemove,
  });

  final List<Map<String, dynamic>> products;
  final _OrderLineDraft line;
  final VoidCallback? onRemove;

  @override
  State<_OrderLineEditor> createState() => _OrderLineEditorState();
}

class _OrderLineEditorState extends State<_OrderLineEditor> {
  @override
  Widget build(BuildContext context) {
    final selectionIsAvailable = widget.line.productId == null ||
        widget.products.any((product) => product['product_id'] == widget.line.productId);
    return Card(
      margin: const EdgeInsets.only(bottom: 8),
      child: Padding(
        padding: const EdgeInsets.all(10),
        child: Column(
          children: [
            DropdownButtonFormField<String>(
              value: selectionIsAvailable ? widget.line.productId : null,
              isExpanded: true,
              decoration: const InputDecoration(labelText: 'Product'),
              items: [
                for (final product in widget.products)
                  DropdownMenuItem(
                    value: product['product_id'] as String,
                    child: Text(
                      '${product['product_name']} · stock '
                      '${(product['stock_quantity'] as num).toStringAsFixed(3)} · '
                      '${MoneyUtils.format((product['selling_price'] as num).toDouble())}',
                      overflow: TextOverflow.ellipsis,
                    ),
                  ),
              ],
              onChanged: (value) => setState(() => widget.line.productId = value),
            ),
            Row(
              children: [
                Expanded(
                  child: TextFormField(
                    initialValue: widget.line.quantity.toString(),
                    keyboardType: const TextInputType.numberWithOptions(decimal: true),
                    decoration: const InputDecoration(labelText: 'Quantity'),
                    onChanged: (value) =>
                        widget.line.quantity = double.tryParse(value.trim()) ?? 0,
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
