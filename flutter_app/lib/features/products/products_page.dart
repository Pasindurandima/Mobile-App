import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../core/utils/money.dart';
import '../../core/widgets/app_widgets.dart';
import '../../models/models.dart';
import '../../providers/app_providers.dart';

class ProductsPage extends ConsumerWidget {
  const ProductsPage({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final products = ref.watch(productsProvider);
    return Scaffold(
      backgroundColor: Colors.transparent,
      floatingActionButton: FloatingActionButton(
        onPressed: () => _openForm(context, ref),
        child: const Icon(Icons.add),
      ),
      body: products.when(
        loading: () => const AppLoading(),
        error:
            (error, _) => AppError(
              message: error.toString(),
              onRetry: () => ref.invalidate(productsProvider),
            ),
        data:
            (items) => RefreshIndicator(
              onRefresh: () async {
                ref.invalidate(productsProvider);
                await Future<void>.delayed(const Duration(milliseconds: 300));
              },
              child:
                  items.isEmpty
                      ? ListView(
                        children: [
                          SizedBox(
                            height: MediaQuery.sizeOf(context).height * 0.65,
                            child: const AppEmpty(
                              title: 'No products',
                              message:
                                  'Add products to use in purchases and invoices.',
                            ),
                          ),
                        ],
                      )
                      : ListView(
                        padding: const EdgeInsets.all(16),
                        children: [
                          for (final product in items)
                            Card(
                              child: ListTile(
                                leading: const CircleAvatar(
                                  child: Icon(Icons.inventory_2_outlined),
                                ),
                                title: Text(product.name),
                                subtitle: Text(
                                  'Stock ${product.stock.toStringAsFixed(3)}'
                                  '${product.unit == null ? '' : ' ${product.unit}'}',
                                ),
                                trailing: Column(
                                  mainAxisAlignment: MainAxisAlignment.center,
                                  crossAxisAlignment: CrossAxisAlignment.end,
                                  children: [
                                    Text(
                                      product.sellingPrice == null
                                          ? '-'
                                          : MoneyUtils.format(
                                            product.sellingPrice!,
                                          ),
                                    ),
                                    Text(
                                      product.costPrice == null
                                          ? 'No cost'
                                          : 'Cost '
                                              '${MoneyUtils.format(product.costPrice!)}',
                                      style: const TextStyle(fontSize: 12),
                                    ),
                                  ],
                                ),
                                onTap: () => _openForm(context, ref, product),
                              ),
                            ),
                        ],
                      ),
            ),
      ),
    );
  }

  Future<void> _openForm(
    BuildContext context,
    WidgetRef ref, [
    Product? product,
  ]) async {
    await showModalBottomSheet<void>(
      context: context,
      isScrollControlled: true,
      builder: (_) => ProductForm(product: product),
    );
    ref.invalidate(productsProvider);
  }
}

class ProductForm extends ConsumerStatefulWidget {
  const ProductForm({super.key, this.product});

  final Product? product;

  @override
  ConsumerState<ProductForm> createState() => _ProductFormState();
}

class _ProductFormState extends ConsumerState<ProductForm> {
  final _formKey = GlobalKey<FormState>();
  late final TextEditingController _name;
  late final TextEditingController _unit;
  late final TextEditingController _cost;
  late final TextEditingController _selling;
  late final TextEditingController _reorder;
  late bool _active;
  bool _busy = false;

  @override
  void initState() {
    super.initState();
    _name = TextEditingController(text: widget.product?.name);
    _unit = TextEditingController(text: widget.product?.unit);
    _cost = TextEditingController(
      text: widget.product?.costPrice?.toStringAsFixed(2),
    );
    _selling = TextEditingController(
      text: widget.product?.sellingPrice?.toStringAsFixed(2),
    );
    _reorder = TextEditingController(
      text: widget.product?.reorderLevel?.toStringAsFixed(3),
    );
    _active = widget.product?.isActive ?? true;
  }

  @override
  void dispose() {
    _name.dispose();
    _unit.dispose();
    _cost.dispose();
    _selling.dispose();
    _reorder.dispose();
    super.dispose();
  }

  double? _optional(String value) =>
      value.trim().isEmpty ? null : MoneyUtils.parse(value);

  Future<void> _save() async {
    if (!(_formKey.currentState?.validate() ?? false)) return;
    setState(() => _busy = true);
    try {
      final repository = ref.read(repositoryProvider);
      if (widget.product == null) {
        final businessId = await ref.read(selectedBusinessProvider.future);
        await repository.createProduct(
          businessId: businessId!,
          name: _name.text.trim(),
          unit: _unit.text.trim().isEmpty ? null : _unit.text.trim(),
          cost: _optional(_cost.text),
          selling: _optional(_selling.text),
          reorder: _optional(_reorder.text),
        );
      } else {
        await repository.updateProduct(
          id: widget.product!.id,
          name: _name.text.trim(),
          unit: _unit.text.trim().isEmpty ? null : _unit.text.trim(),
          cost: _optional(_cost.text),
          selling: _optional(_selling.text),
          reorder: _optional(_reorder.text),
          isActive: _active,
        );
      }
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
        child: SingleChildScrollView(
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Text(
                widget.product == null ? 'Add product' : 'Edit product',
                style: Theme.of(context).textTheme.titleLarge,
              ),
              const SizedBox(height: 14),
              AppTextField(
                label: 'Product name',
                controller: _name,
                prefixIcon: Icons.inventory_2_outlined,
                validator:
                    (value) =>
                        (value?.trim().length ?? 0) < 2 ? 'Enter a name' : null,
              ),
              const SizedBox(height: 12),
              AppTextField(
                label: 'Unit (optional)',
                controller: _unit,
                prefixIcon: Icons.scale_outlined,
              ),
              const SizedBox(height: 12),
              AppTextField(
                label: 'Cost price',
                controller: _cost,
                keyboardType: const TextInputType.numberWithOptions(
                  decimal: true,
                ),
                prefixIcon: Icons.price_change_outlined,
              ),
              const SizedBox(height: 12),
              AppTextField(
                label: 'Selling price',
                controller: _selling,
                keyboardType: const TextInputType.numberWithOptions(
                  decimal: true,
                ),
                prefixIcon: Icons.sell_outlined,
              ),
              const SizedBox(height: 12),
              AppTextField(
                label: 'Reorder level',
                controller: _reorder,
                keyboardType: const TextInputType.numberWithOptions(
                  decimal: true,
                ),
                prefixIcon: Icons.notifications_active_outlined,
              ),
              if (widget.product != null)
                SwitchListTile(
                  title: const Text('Active product'),
                  value: _active,
                  onChanged: (value) => setState(() => _active = value),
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
                        : const Text('Save product'),
              ),
            ],
          ),
        ),
      ),
    );
  }
}
