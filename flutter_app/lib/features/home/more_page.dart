import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

class MorePage extends ConsumerWidget {
  const MorePage({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final items = [
      ('Payment calendar', Icons.calendar_month_outlined, '/due'),
      ('Money received', Icons.trending_up_outlined, '/income'),
      ('Products', Icons.inventory_2_outlined, '/products'),
      ('Customers', Icons.people_outline, '/customers'),
      ('Customer invoices', Icons.receipt_outlined, '/invoices'),
      ('Reports', Icons.bar_chart_outlined, '/reports'),
      ('Settings', Icons.settings_outlined, '/settings'),
    ];

    return ListView(
      padding: const EdgeInsets.all(16),
      children: [
        for (final item in items)
          Card(
            child: ListTile(
              leading: Icon(item.$2),
              title: Text(item.$1),
              trailing: const Icon(Icons.chevron_right),
              onTap: () => context.go(item.$3),
            ),
          ),
      ],
    );
  }
}
