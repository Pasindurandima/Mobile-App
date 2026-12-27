import 'package:fl_chart/fl_chart.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../core/utils/money.dart';
import '../../core/widgets/app_widgets.dart';
import '../../providers/app_providers.dart';

class ReportsPage extends ConsumerWidget {
  const ReportsPage({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final summary = ref.watch(dashboardProvider);
    final chart = ref.watch(monthlyPurchasesProvider);
    final suppliers = ref.watch(suppliersProvider);
    final purchases = ref.watch(purchasesProvider);
    final payments = ref.watch(paymentsProvider);
    final invoices = ref.watch(invoicesProvider);

    return RefreshIndicator(
      onRefresh: () async {
        ref.invalidate(dashboardProvider);
        ref.invalidate(monthlyPurchasesProvider);
        ref.invalidate(suppliersProvider);
        ref.invalidate(purchasesProvider);
        ref.invalidate(paymentsProvider);
        ref.invalidate(invoicesProvider);
        await Future<void>.delayed(const Duration(milliseconds: 300));
      },
      child: ListView(
        padding: const EdgeInsets.all(16),
        children: [
          summary.when(
            loading: () => const AppLoading(),
            error: (error, _) => AppError(message: error.toString()),
            data:
                (data) => Column(
                  children: [
                    _ReportCard(
                      title: 'Supplier outstanding',
                      value: MoneyUtils.format(data.supplierOutstanding),
                      icon: Icons.storefront_outlined,
                    ),
                    _ReportCard(
                      title: 'Customer outstanding',
                      value: MoneyUtils.format(data.customerOutstanding),
                      icon: Icons.people_outline,
                    ),
                    _ReportCard(
                      title: 'Customer invoices',
                      value: MoneyUtils.format(data.customerInvoices),
                      icon: Icons.receipt_outlined,
                    ),
                    _ReportCard(
                      title: 'Customer payments',
                      value: MoneyUtils.format(data.customerPaid),
                      icon: Icons.payments_outlined,
                    ),
                  ],
                ),
          ),
          const SizedBox(height: 18),
          AppSectionTitle('Monthly purchase totals'),
          AppCard(
            child: SizedBox(
              height: 260,
              child: chart.when(
                loading: () => const AppLoading(),
                error: (error, _) => AppError(message: error.toString()),
                data: (points) {
                  if (points.isEmpty) {
                    return const AppEmpty(
                      title: 'No chart data',
                      message: 'Create purchases to populate the chart.',
                    );
                  }
                  return BarChart(
                    BarChartData(
                      gridData: const FlGridData(show: false),
                      borderData: FlBorderData(show: false),
                      titlesData: FlTitlesData(
                        topTitles: const AxisTitles(
                          sideTitles: SideTitles(showTitles: false),
                        ),
                        rightTitles: const AxisTitles(
                          sideTitles: SideTitles(showTitles: false),
                        ),
                        leftTitles: const AxisTitles(
                          sideTitles: SideTitles(showTitles: false),
                        ),
                        bottomTitles: AxisTitles(
                          sideTitles: SideTitles(
                            showTitles: true,
                            reservedSize: 32,
                            getTitlesWidget: (value, meta) {
                              final index = value.toInt();
                              if (index < 0 || index >= points.length) {
                                return const SizedBox.shrink();
                              }
                              return Text(
                                points[index].label.substring(5),
                                style: const TextStyle(fontSize: 10),
                              );
                            },
                          ),
                        ),
                      ),
                      barGroups: [
                        for (var i = 0; i < points.length; i++)
                          BarChartGroupData(
                            x: i,
                            barRods: [
                              BarChartRodData(
                                toY: points[i].value,
                                color: Colors.indigo,
                                width: 18,
                                borderRadius: BorderRadius.circular(6),
                              ),
                            ],
                          ),
                      ],
                    ),
                  );
                },
              ),
            ),
          ),
          const SizedBox(height: 18),
          AppSectionTitle('Record counts'),
          suppliers.when(
            loading: () => const SizedBox.shrink(),
            error: (_, __) => const SizedBox.shrink(),
            data:
                (items) => _ReportCard(
                  title: 'Suppliers',
                  value: items.length.toString(),
                  icon: Icons.storefront_outlined,
                ),
          ),
          purchases.when(
            loading: () => const SizedBox.shrink(),
            error: (_, __) => const SizedBox.shrink(),
            data:
                (items) => _ReportCard(
                  title: 'Purchases',
                  value: items.length.toString(),
                  icon: Icons.receipt_long_outlined,
                ),
          ),
          payments.when(
            loading: () => const SizedBox.shrink(),
            error: (_, __) => const SizedBox.shrink(),
            data:
                (items) => _ReportCard(
                  title: 'Supplier payments',
                  value: items.length.toString(),
                  icon: Icons.payments_outlined,
                ),
          ),
          invoices.when(
            loading: () => const SizedBox.shrink(),
            error: (_, __) => const SizedBox.shrink(),
            data:
                (items) => _ReportCard(
                  title: 'Customer invoices',
                  value: items.length.toString(),
                  icon: Icons.receipt_outlined,
                ),
          ),
        ],
      ),
    );
  }
}

class _ReportCard extends StatelessWidget {
  const _ReportCard({
    required this.title,
    required this.value,
    required this.icon,
  });

  final String title;
  final String value;
  final IconData icon;

  @override
  Widget build(BuildContext context) {
    return Card(
      child: ListTile(
        leading: Icon(icon, color: Colors.indigo),
        title: Text(title),
        trailing: Text(
          value,
          style: Theme.of(
            context,
          ).textTheme.titleMedium?.copyWith(fontWeight: FontWeight.bold),
        ),
      ),
    );
  }
}
