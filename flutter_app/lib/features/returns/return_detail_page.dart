import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../core/utils/money.dart';
import '../../core/widgets/app_widgets.dart';
import 'returns_providers.dart';

class ReturnDetailPage extends ConsumerStatefulWidget {
  const ReturnDetailPage({super.key, required this.returnId});

  final String returnId;

  @override
  ConsumerState<ReturnDetailPage> createState() => _ReturnDetailPageState();
}

class _ReturnDetailPageState extends ConsumerState<ReturnDetailPage> {
  bool _busy = false;

  Future<void> _changeStatus(String status) async {
    setState(() => _busy = true);
    try {
      await ref.read(returnsRepositoryProvider).setStatus(widget.returnId, status);
      ref.invalidate(salesReturnProvider(widget.returnId));
      ref.invalidate(returnsProvider);
    } catch (error) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text(error.toString())),
        );
      }
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final record = ref.watch(salesReturnProvider(widget.returnId));
    return Scaffold(
      appBar: AppBar(title: const Text('Sales return')),
      body: record.when(
        loading: () => const AppLoading(),
        error: (error, _) => AppError(message: error.toString()),
        data: (item) {
          if (item == null) {
            return const AppEmpty(
              title: 'Return unavailable',
              message: 'This return may have been removed or access changed.',
            );
          }
          return ListView(
            padding: const EdgeInsets.all(16),
            children: [
              Text(item.number, style: Theme.of(context).textTheme.titleLarge),
              const SizedBox(height: 6),
              Text('Invoice ${item.invoiceNumber ?? ''}'),
              Text(item.customerName ?? 'Customer'),
              const SizedBox(height: 8),
              Chip(label: Text(item.status.toUpperCase())),
              if (item.notes?.isNotEmpty ?? false) ...[
                const AppSectionTitle('Notes'),
                Text(item.notes!),
              ],
              const AppSectionTitle('Requested items'),
              for (final line in item.items)
                Card(
                  child: ListTile(
                    title: Text(line.productName),
                    subtitle: Text(line.reason),
                    trailing: Text('Qty ${line.quantity}'),
                  ),
                ),
              if (item.status == 'draft') ...[
                const SizedBox(height: 12),
                const Text(
                  'Approval does not post a refund, adjust the invoice balance, '
                  'or change stock.',
                ),
                const SizedBox(height: 8),
                Wrap(
                  spacing: 12,
                  runSpacing: 8,
                  children: [
                    FilledButton.icon(
                      onPressed: _busy ? null : () => _changeStatus('approved'),
                      icon: const Icon(Icons.check),
                      label: const Text('Approve'),
                    ),
                    OutlinedButton.icon(
                      onPressed: _busy ? null : () => _changeStatus('void'),
                      icon: const Icon(Icons.block),
                      label: const Text('Void draft'),
                    ),
                  ],
                ),
              ],
              const SizedBox(height: 12),
              Text(
                'Created ${MoneyUtils.formatDate(item.createdAt)}',
                style: Theme.of(context).textTheme.bodySmall,
              ),
            ],
          );
        },
      ),
    );
  }
}
