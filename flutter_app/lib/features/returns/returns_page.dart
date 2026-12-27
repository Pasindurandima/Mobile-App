import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../core/widgets/app_widgets.dart';
import 'return_detail_page.dart';
import 'return_form_page.dart';
import 'returns_providers.dart';

class ReturnsPage extends ConsumerWidget {
  const ReturnsPage({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final returns = ref.watch(returnsProvider);
    return Scaffold(
      backgroundColor: Colors.transparent,
      floatingActionButton: FloatingActionButton.extended(
        onPressed:
            () => Navigator.of(context)
                .push(
                  MaterialPageRoute<void>(
                    builder: (_) => const ReturnFormPage(),
                  ),
                )
                .then((_) => ref.invalidate(returnsProvider)),
        icon: const Icon(Icons.assignment_return_outlined),
        label: const Text('New return'),
      ),
      body: returns.when(
        loading: () => const AppLoading(),
        error:
            (error, _) => AppError(
              message: error.toString(),
              onRetry: () => ref.invalidate(returnsProvider),
            ),
        data:
            (items) => RefreshIndicator(
              onRefresh: () async {
                ref.invalidate(returnsProvider);
                await ref.read(returnsProvider.future);
              },
              child:
                  items.isEmpty
                      ? ListView(
                        children: [
                          SizedBox(
                            height: MediaQuery.sizeOf(context).height * .65,
                            child: const AppEmpty(
                              title: 'No sales returns',
                              message:
                                  'Create a return from an issued customer invoice.',
                            ),
                          ),
                        ],
                      )
                      : ListView(
                        padding: const EdgeInsets.all(16),
                        children: [
                          for (final item in items)
                            Card(
                              child: ListTile(
                                leading: const CircleAvatar(
                                  child: Icon(Icons.assignment_return_outlined),
                                ),
                                title: Text(
                                  item.customerName ?? 'Customer',
                                  maxLines: 1,
                                  overflow: TextOverflow.ellipsis,
                                ),
                                subtitle: Text(
                                  '${item.number} · Invoice '
                                  '${item.invoiceNumber ?? ''}',
                                ),
                                trailing: _ReturnStatus(item.status),
                                onTap:
                                    () => Navigator.of(context).push(
                                      MaterialPageRoute<void>(
                                        builder:
                                            (_) => ReturnDetailPage(
                                              returnId: item.id,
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

class _ReturnStatus extends StatelessWidget {
  const _ReturnStatus(this.status);

  final String status;

  @override
  Widget build(BuildContext context) {
    final color = switch (status) {
      'approved' => Colors.green,
      'void' => Colors.grey,
      _ => Colors.orange,
    };
    return Text(
      status.toUpperCase(),
      style: TextStyle(color: color, fontWeight: FontWeight.w600, fontSize: 12),
    );
  }
}
