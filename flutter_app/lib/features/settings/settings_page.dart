import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:supabase_flutter/supabase_flutter.dart';

import '../../core/widgets/app_widgets.dart';
import '../../models/models.dart';
import '../../providers/app_providers.dart';

class SettingsPage extends ConsumerWidget {
  const SettingsPage({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final business = ref.watch(currentBusinessProvider);
    final profile = ref.watch(profileProvider);

    return business.when(
      loading: () => const AppLoading(),
      error: (error, _) => AppError(message: error.toString()),
      data:
          (current) => profile.when(
            loading: () => const AppLoading(),
            error: (error, _) => AppError(message: error.toString()),
            data: (data) => SettingsContent(business: current, profile: data),
          ),
    );
  }
}

class SettingsContent extends ConsumerStatefulWidget {
  const SettingsContent({
    super.key,
    required this.business,
    required this.profile,
  });

  final Business? business;
  final Map<String, dynamic> profile;

  @override
  ConsumerState<SettingsContent> createState() => _SettingsContentState();
}

class _SettingsContentState extends ConsumerState<SettingsContent> {
  final _formKey = GlobalKey<FormState>();
  late final TextEditingController _name;
  late final TextEditingController _businessName;
  late final TextEditingController _currency;
  late final TextEditingController _phone;
  late final TextEditingController _address;
  bool _busy = false;

  @override
  void initState() {
    super.initState();
    _name = TextEditingController(text: widget.profile['full_name'] as String?);
    _businessName = TextEditingController(text: widget.business?.name);
    _currency = TextEditingController(
      text: widget.business?.currencyCode ?? 'LKR',
    );
    _phone = TextEditingController(text: widget.business?.phone);
    _address = TextEditingController(text: widget.business?.address);
  }

  @override
  void dispose() {
    _name.dispose();
    _businessName.dispose();
    _currency.dispose();
    _phone.dispose();
    _address.dispose();
    super.dispose();
  }

  Future<void> _save() async {
    if (!(_formKey.currentState?.validate() ?? false)) return;
    setState(() => _busy = true);
    try {
      final repository = ref.read(repositoryProvider);
      await repository.updateProfile(_name.text.trim());
      if (widget.business != null) {
        await repository.updateBusiness(
          id: widget.business!.id,
          name: _businessName.text.trim(),
          currency: _currency.text.trim().toUpperCase(),
          phone: _phone.text.trim().isEmpty ? null : _phone.text.trim(),
          address: _address.text.trim().isEmpty ? null : _address.text.trim(),
        );
      }
      ref.invalidate(profileProvider);
      ref.invalidate(currentBusinessProvider);
      if (mounted) {
        ScaffoldMessenger.of(
          context,
        ).showSnackBar(const SnackBar(content: Text('Settings saved')));
      }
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

  Future<void> _signOut() async {
    await Supabase.instance.client.auth.signOut();
    await ref.read(selectedBusinessProvider.notifier).clear();
    if (mounted) context.go('/login');
  }

  @override
  Widget build(BuildContext context) {
    return ListView(
      padding: const EdgeInsets.all(16),
      children: [
        Form(
          key: _formKey,
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              AppSectionTitle('Profile'),
              AppTextField(
                label: 'Full name',
                controller: _name,
                prefixIcon: Icons.person_outline,
                validator:
                    (value) =>
                        (value?.trim().length ?? 0) < 2
                            ? 'Enter your name'
                            : null,
              ),
              const SizedBox(height: 18),
              AppSectionTitle('Business'),
              AppTextField(
                label: 'Business name',
                controller: _businessName,
                prefixIcon: Icons.storefront_outlined,
                validator:
                    (value) =>
                        (value?.trim().length ?? 0) < 2
                            ? 'Enter a business name'
                            : null,
              ),
              const SizedBox(height: 12),
              AppTextField(
                label: 'Currency code',
                controller: _currency,
                prefixIcon: Icons.payments_outlined,
                validator:
                    (value) =>
                        (value?.trim().length ?? 0) != 3
                            ? 'Use 3 letters'
                            : null,
              ),
              const SizedBox(height: 12),
              AppTextField(
                label: 'Phone',
                controller: _phone,
                keyboardType: TextInputType.phone,
                prefixIcon: Icons.phone_outlined,
              ),
              const SizedBox(height: 12),
              AppTextField(
                label: 'Address',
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
                        : const Text('Save settings'),
              ),
              const SizedBox(height: 12),
              OutlinedButton.icon(
                onPressed: () => context.go('/business'),
                icon: const Icon(Icons.swap_horiz),
                label: const Text('Switch business'),
              ),
              const SizedBox(height: 12),
              OutlinedButton.icon(
                onPressed: _signOut,
                icon: const Icon(Icons.logout),
                label: const Text('Sign out'),
              ),
            ],
          ),
        ),
      ],
    );
  }
}
