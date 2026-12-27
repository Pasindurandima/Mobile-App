import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:supabase_flutter/supabase_flutter.dart';

import '../../core/widgets/app_widgets.dart';
import '../../providers/app_providers.dart';

class BusinessPage extends ConsumerWidget {
  const BusinessPage({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final memberships = ref.watch(membershipsProvider);

    return Scaffold(
      appBar: AppBar(
        title: const Text('Your businesses'),
        actions: [
          IconButton(
            tooltip: 'Sign out',
            onPressed: () async {
              await Supabase.instance.client.auth.signOut();
              await ref.read(selectedBusinessProvider.notifier).clear();
              if (context.mounted) context.go('/login');
            },
            icon: const Icon(Icons.logout),
          ),
        ],
      ),
      body: memberships.when(
        loading: () => const AppLoading(),
        error: (error, _) => AppError(message: error.toString()),
        data:
            (items) => ListView(
              padding: const EdgeInsets.all(16),
              children: [
                Text(
                  items.isEmpty
                      ? 'Create your first business'
                      : 'Choose a business',
                  style: Theme.of(context).textTheme.titleLarge,
                ),
                const SizedBox(height: 12),
                for (final item in items)
                  Card(
                    child: ListTile(
                      leading: const CircleAvatar(
                        child: Icon(Icons.storefront_outlined),
                      ),
                      title: Text(item.business.name),
                      subtitle: Text(
                        '${item.role} · ${item.business.currencyCode}',
                      ),
                      trailing: const Icon(Icons.chevron_right),
                      onTap: () async {
                        await ref
                            .read(selectedBusinessProvider.notifier)
                            .select(item.business.id);
                        if (context.mounted) context.go('/home');
                      },
                    ),
                  ),
                const SizedBox(height: 16),
                OutlinedButton.icon(
                  onPressed: () => _createBusiness(context, ref),
                  icon: const Icon(Icons.add_business_outlined),
                  label: const Text('Create a new business'),
                ),
              ],
            ),
      ),
    );
  }

  Future<void> _createBusiness(BuildContext context, WidgetRef ref) async {
    final created = await showModalBottomSheet<String>(
      context: context,
      isScrollControlled: true,
      builder: (_) => const BusinessCreateSheet(),
    );
    if (created == null) return;
    await ref.read(selectedBusinessProvider.notifier).select(created);
    ref.invalidate(membershipsProvider);
    if (context.mounted) context.go('/home');
  }
}

class BusinessCreateSheet extends ConsumerStatefulWidget {
  const BusinessCreateSheet({super.key});

  @override
  ConsumerState<BusinessCreateSheet> createState() =>
      _BusinessCreateSheetState();
}

class _BusinessCreateSheetState extends ConsumerState<BusinessCreateSheet> {
  final _formKey = GlobalKey<FormState>();
  final _name = TextEditingController();
  final _currency = TextEditingController(text: 'LKR');
  final _phone = TextEditingController();
  final _address = TextEditingController();
  bool _busy = false;

  @override
  void dispose() {
    _name.dispose();
    _currency.dispose();
    _phone.dispose();
    _address.dispose();
    super.dispose();
  }

  Future<void> _save() async {
    if (!(_formKey.currentState?.validate() ?? false)) return;
    setState(() => _busy = true);
    try {
      final id = await ref
          .read(repositoryProvider)
          .createBusiness(
            name: _name.text.trim(),
            currency: _currency.text.trim().toUpperCase(),
            phone: _phone.text.trim().isEmpty ? null : _phone.text.trim(),
            address: _address.text.trim().isEmpty ? null : _address.text.trim(),
          );
      if (mounted) Navigator.pop(context, id);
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
                'Create business',
                style: Theme.of(context).textTheme.titleLarge,
              ),
              const SizedBox(height: 16),
              AppTextField(
                label: 'Business name',
                controller: _name,
                prefixIcon: Icons.storefront_outlined,
                validator:
                    (value) =>
                        (value?.trim().length ?? 0) < 2 ? 'Enter a name' : null,
              ),
              const SizedBox(height: 12),
              AppTextField(
                label: 'Currency code',
                controller: _currency,
                prefixIcon: Icons.payments_outlined,
                validator:
                    (value) =>
                        (value?.trim().length ?? 0) != 3
                            ? 'Use a 3-letter code'
                            : null,
              ),
              const SizedBox(height: 12),
              AppTextField(
                label: 'Phone (optional)',
                controller: _phone,
                keyboardType: TextInputType.phone,
                prefixIcon: Icons.phone_outlined,
              ),
              const SizedBox(height: 12),
              AppTextField(
                label: 'Address (optional)',
                controller: _address,
                prefixIcon: Icons.location_on_outlined,
                minLines: 2,
                maxLines: 3,
              ),
              const SizedBox(height: 18),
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
                        : const Text('Create business'),
              ),
            ],
          ),
        ),
      ),
    );
  }
}
