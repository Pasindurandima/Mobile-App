import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:supabase_flutter/supabase_flutter.dart';

import '../../core/widgets/app_widgets.dart';
import '../../providers/app_providers.dart';
import 'inventory_providers.dart';

class InventoryPage extends ConsumerStatefulWidget {
  const InventoryPage({super.key});

  @override
  ConsumerState<InventoryPage> createState() => _InventoryPageState();
}

class _InventoryPageState extends ConsumerState<InventoryPage> {
  final _search = TextEditingController();
  final _barcode = TextEditingController();
  String? _barcodeMessage;

  @override
  void dispose() {
    _search.dispose();
    _barcode.dispose();
    super.dispose();
  }

  Future<void> _adjust(Map<String, dynamic> product) async {
    final changed = await showDialog<bool>(
      context: context,
      builder: (_) => StockAdjustmentForm(product: product),
    );
    if (changed == true) ref.invalidate(inventoryProductsProvider);
  }

  Future<void> _editBarcode(Map<String, dynamic> product) async {
    final controller = TextEditingController(
      text: product['barcode'] as String? ?? '',
    );
    final barcode = await showDialog<String?>(
      context: context,
      builder:
          (context) => AlertDialog(
            title: const Text('Set product barcode'),
            content: TextField(
              controller: controller,
              autofocus: true,
              textInputAction: TextInputAction.done,
              decoration: const InputDecoration(
                labelText: 'Barcode',
                helperText: 'Type or scan with a keyboard-wedge scanner.',
              ),
              onSubmitted: (_) => Navigator.pop(context, controller.text),
            ),
            actions: [
              TextButton(
                onPressed: () => Navigator.pop(context),
                child: const Text('Cancel'),
              ),
              TextButton(
                onPressed: () => Navigator.pop(context, ''),
                child: const Text('Remove'),
              ),
              FilledButton(
                onPressed: () => Navigator.pop(context, controller.text),
                child: const Text('Save'),
              ),
            ],
          ),
    );
    controller.dispose();
    if (barcode == null) return;
    final normalized = barcode.trim();
    if (normalized.length > 128) {
      _message('Barcode must be 128 characters or fewer.');
      return;
    }
    try {
      await Supabase.instance.client
          .from('products')
          .update({'barcode': normalized.isEmpty ? null : normalized})
          .eq('id', product['product_id'] as String)
          .eq('business_id', product['business_id'] as String);
      ref.invalidate(inventoryProductsProvider);
      if (mounted) _message(normalized.isEmpty ? 'Barcode removed.' : 'Barcode saved.');
    } catch (error) {
      if (mounted) _message('Could not save barcode: $error');
    }
  }

  void _lookupBarcode(List<Map<String, dynamic>> products) {
    final value = _barcode.text.trim();
    final matches = products.where((item) => item['barcode'] == value);
    setState(() {
      if (value.isEmpty) {
        _barcodeMessage = 'Enter a barcode to look it up.';
      } else if (matches.isEmpty) {
        _barcodeMessage = 'No product found for "$value".';
      } else {
        final product = matches.first;
        _barcodeMessage =
            '${product['product_name']} · stock '
            '${_quantity(product['stock_quantity'])}'
            '${product['unit'] == null ? '' : ' ${product['unit']}'}';
      }
    });
  }

  void _message(String text) {
    ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(text)));
  }

  static String _quantity(dynamic value) =>
      ((value as num?)?.toDouble() ?? 0).toStringAsFixed(3);

  @override
  Widget build(BuildContext context) {
    final inventory = ref.watch(inventoryProductsProvider);
    return Scaffold(
      backgroundColor: Colors.transparent,
      body: inventory.when(
        loading: () => const AppLoading(label: 'Loading inventory...'),
        error:
            (error, _) => AppError(
              message: error.toString(),
              onRetry: () => ref.invalidate(inventoryProductsProvider),
            ),
        data: (products) {
          final query = _search.text.trim().toLowerCase();
          final filtered =
              products
                  .where(
                    (item) =>
                        query.isEmpty ||
                        (item['product_name'] as String)
                            .toLowerCase()
                            .contains(query) ||
                        ((item['barcode'] as String?)?.contains(query) ??
                            false),
                  )
                  .toList();
          return RefreshIndicator(
            onRefresh: () async {
              ref.invalidate(inventoryProductsProvider);
              await ref.read(inventoryProductsProvider.future);
            },
            child: ListView(
              padding: const EdgeInsets.all(16),
              children: [
                TextField(
                  controller: _barcode,
                  textInputAction: TextInputAction.search,
                  onSubmitted: (_) => _lookupBarcode(products),
                  decoration: InputDecoration(
                    labelText: 'Barcode lookup',
                    hintText: 'Type or scan a barcode',
                    prefixIcon: const Icon(Icons.qr_code_scanner),
                    suffixIcon: IconButton(
                      tooltip: 'Look up barcode',
                      onPressed: () => _lookupBarcode(products),
                      icon: const Icon(Icons.search),
                    ),
                  ),
                ),
                if (_barcodeMessage != null) ...[
                  const SizedBox(height: 8),
                  Text(_barcodeMessage!, style: Theme.of(context).textTheme.bodySmall),
                ],
                const SizedBox(height: 12),
                TextField(
                  controller: _search,
                  onChanged: (_) => setState(() {}),
                  decoration: const InputDecoration(
                    labelText: 'Find a product',
                    prefixIcon: Icon(Icons.search),
                  ),
                ),
                const SizedBox(height: 12),
                if (products.isEmpty)
                  const AppEmpty(
                    title: 'No inventory yet',
                    message: 'Add products before recording stock adjustments.',
                  )
                else if (filtered.isEmpty)
                  const AppEmpty(
                    title: 'No matching products',
                    message: 'Try another product name or barcode.',
                  )
                else
                  for (final product in filtered)
                    Card(
                      margin: const EdgeInsets.only(bottom: 10),
                      child: ListTile(
                        leading: const CircleAvatar(
                          child: Icon(Icons.inventory_2_outlined),
                        ),
                        title: Text(product['product_name'] as String),
                        subtitle: Text(
                          'Stock ${_quantity(product['stock_quantity'])}'
                          '${product['unit'] == null ? '' : ' ${product['unit']}'}'
                          '${product['barcode'] == null ? '' : '\nBarcode ${product['barcode']}'}',
                        ),
                        isThreeLine: product['barcode'] != null,
                        trailing: PopupMenuButton<String>(
                          tooltip: 'Inventory actions',
                          onSelected: (action) {
                            if (action == 'adjust') _adjust(product);
                            if (action == 'barcode') _editBarcode(product);
                          },
                          itemBuilder:
                              (_) => const [
                                PopupMenuItem(
                                  value: 'adjust',
                                  child: Text('Adjust stock'),
                                ),
                                PopupMenuItem(
                                  value: 'barcode',
                                  child: Text('Set barcode'),
                                ),
                              ],
                        ),
                        onTap: () => _adjust(product),
                      ),
                    ),
                const SizedBox(height: 8),
                const AppSectionTitle('Recent stock activity'),
                _MovementHistory(businessId: products.isEmpty
                    ? null
                    : products.first['business_id'] as String),
              ],
            ),
          );
        },
      ),
    );
  }
}

class _MovementHistory extends ConsumerWidget {
  const _MovementHistory({required this.businessId});

  final String? businessId;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    if (businessId == null) {
      return const Text('Select a business to view stock activity.');
    }
    final movements = ref.watch(stockMovementsProvider(businessId!));
    return movements.when(
      loading: () => const LinearProgressIndicator(),
      error: (error, _) => Text('Could not load activity: $error'),
      data: (items) {
        if (items.isEmpty) return const Text('No stock adjustments recorded.');
        return Column(
          children: [
            for (final movement in items)
              Card(
                margin: const EdgeInsets.only(bottom: 8),
                child: ListTile(
                  dense: true,
                  leading: Icon(
                    (movement['quantity_change'] as num).isNegative
                        ? Icons.remove_circle_outline
                        : Icons.add_circle_outline,
                  ),
                  title: Text(
                    '${(movement['products'] as Map?)?['product_name'] ?? 'Product'} · '
                    '${(movement['quantity_change'] as num).toString()}',
                  ),
                  subtitle: Text(
                    '${movement['reason']} · '
                    '${movement['movement_type'] == 'order_fulfillment' ? 'Order fulfilled' : 'Stock adjustment'}',
                  ),
                ),
              ),
          ],
        );
      },
    );
  }
}

class StockAdjustmentForm extends ConsumerStatefulWidget {
  const StockAdjustmentForm({super.key, required this.product});

  final Map<String, dynamic> product;

  @override
  ConsumerState<StockAdjustmentForm> createState() => _StockAdjustmentFormState();
}

class _StockAdjustmentFormState extends ConsumerState<StockAdjustmentForm> {
  final _formKey = GlobalKey<FormState>();
  final _delta = TextEditingController();
  final _reason = TextEditingController();
  bool _busy = false;

  @override
  void dispose() {
    _delta.dispose();
    _reason.dispose();
    super.dispose();
  }

  Future<void> _save() async {
    if (!(_formKey.currentState?.validate() ?? false)) return;
    setState(() => _busy = true);
    try {
      final productId = widget.product['product_id'] as String;
      final businessId = widget.product['business_id'] as String;
      await Supabase.instance.client.rpc(
        'adjust_inventory',
        params: {
          'p_business': businessId,
          'p_product': productId,
          'p_quantity_change': double.parse(_delta.text.trim()),
          'p_reason': _reason.text.trim(),
        },
      );
      ref.invalidate(inventoryProductsProvider);
      ref.invalidate(stockMovementsProvider(businessId));
      if (mounted) Navigator.pop(context, true);
    } catch (error) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text('Stock adjustment failed: $error')),
        );
      }
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final stock = (widget.product['stock_quantity'] as num?)?.toDouble() ?? 0;
    return AlertDialog(
      title: Text('Adjust ${widget.product['product_name']}'),
      content: Form(
        key: _formKey,
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            Align(
              alignment: Alignment.centerLeft,
              child: Text('Current stock ${stock.toStringAsFixed(3)}'),
            ),
            const SizedBox(height: 12),
            TextFormField(
              controller: _delta,
              autofocus: true,
              keyboardType: const TextInputType.numberWithOptions(
                decimal: true,
                signed: true,
              ),
              decoration: const InputDecoration(
                labelText: 'Quantity change',
                helperText: 'Use a positive number to add; negative to remove.',
              ),
              validator: (value) {
                final parsed = double.tryParse(value?.trim() ?? '');
                if (parsed == null || !parsed.isFinite || parsed == 0) {
                  return 'Enter a non-zero quantity';
                }
                if (parsed.abs() > 100000000) return 'Quantity is too large';
                if (stock + parsed < 0) return 'Stock cannot become negative';
                return null;
              },
            ),
            const SizedBox(height: 12),
            TextFormField(
              controller: _reason,
              maxLength: 200,
              decoration: const InputDecoration(
                labelText: 'Reason',
                hintText: 'e.g. Damaged, count correction',
              ),
              validator:
                  (value) =>
                      (value?.trim().isEmpty ?? true)
                          ? 'Enter a reason'
                          : null,
            ),
          ],
        ),
      ),
      actions: [
        TextButton(
          onPressed: _busy ? null : () => Navigator.pop(context, false),
          child: const Text('Cancel'),
        ),
        FilledButton(
          onPressed: _busy ? null : _save,
          child:
              _busy
                  ? const SizedBox(
                    width: 18,
                    height: 18,
                    child: CircularProgressIndicator(strokeWidth: 2),
                  )
                  : const Text('Save adjustment'),
        ),
      ],
    );
  }
}
