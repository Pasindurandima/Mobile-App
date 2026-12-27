import 'package:fl_chart/fl_chart.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../core/utils/money.dart';
import '../../core/widgets/app_widgets.dart';
import '../../providers/app_providers.dart';

class DashboardPage extends ConsumerWidget {
  const DashboardPage({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final summary = ref.watch(dashboardProvider);
    final chart = ref.watch(monthlyPurchasesProvider);
    final purchases = ref.watch(purchasesProvider);
    final payments = ref.watch(paymentsProvider);

    return RefreshIndicator(
      onRefresh: () async {
        ref.invalidate(dashboardProvider);
        ref.invalidate(monthlyPurchasesProvider);
        ref.invalidate(purchasesProvider);
        ref.invalidate(paymentsProvider);
        await Future<void>.delayed(const Duration(milliseconds: 300));
      },
      child: summary.when(
        loading: () => const AppLoading(),
        error:
            (error, _) => AppError(
              message: error.toString(),
              onRetry: () => ref.invalidate(dashboardProvider),
            ),
        data:
            (data) => ListView(
              padding: const EdgeInsets.all(16),
              children: [
                Text(
                  'Today’s financial position',
                  style: Theme.of(context).textTheme.titleLarge,
                ),
                const SizedBox(height: 12),
                GridView.count(
                  shrinkWrap: true,
                  physics: const NeverScrollableScrollPhysics(),
                  crossAxisCount: 2,
                  mainAxisSpacing: 10,
                  crossAxisSpacing: 10,
                  childAspectRatio: 1.35,
                  children: [
                    SummaryTile(
                      label: 'Supplier outstanding',
                      value: MoneyUtils.format(data.supplierOutstanding, 'LKR'),
                      icon: Icons.storefront_outlined,
                      color: Colors.orange,
                    ),
                    SummaryTile(
                      label: 'Customer outstanding',
                      value: MoneyUtils.format(data.customerOutstanding, 'LKR'),
                      icon: Icons.people_outline,
                      color: Colors.blue,
                    ),
                    SummaryTile(
                      label: 'Total purchases',
                      value: MoneyUtils.format(data.totalPurchases, 'LKR'),
                      icon: Icons.receipt_long_outlined,
                      color: Colors.indigo,
                    ),
                    SummaryTile(
                      label: 'Supplier payments',
                      value: MoneyUtils.format(data.supplierPayments, 'LKR'),
                      icon: Icons.payments_outlined,
                      color: Colors.green,
                    ),
                  ],
                ),
                const SizedBox(height: 18),
                AppSectionTitle('Monthly purchases'),
                AppCard(
                  child: SizedBox(
                    height: 220,
                    child: chart.when(
                      loading: () => const AppLoading(),
                      error: (error, _) => AppError(message: error.toString()),
                      data: (points) {
                        if (points.isEmpty) {
                          return const AppEmpty(
                            title: 'No purchase chart',
                            message: 'Create a purchase to see monthly totals.',
                          );
                        }
                        final spots = [
                          for (var i = 0; i < points.length; i++)
                            FlSpot(i.toDouble(), points[i].value),
                        ];
                        return LineChart(
                          LineChartData(
                            gridData: const FlGridData(show: false),
                            borderData: FlBorderData(show: false),
                            titlesData: FlTitlesData(
                              topTitles: const AxisTitles(
                                sideTitles: SideTitles(showTitles: false),
                              ),
                              rightTitles: const AxisTitles(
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
                                    return Padding(
                                      padding: const EdgeInsets.only(top: 8),
                                      child: Text(
                                        points[index].label.substring(5),
                                        style: const TextStyle(fontSize: 10),
                                      ),
                                    );
                                  },
                                ),
                              ),
                              leftTitles: const AxisTitles(
                                sideTitles: SideTitles(showTitles: false),
                              ),
                            ),
                            lineBarsData: [
                              LineChartBarData(
                                spots: spots,
                                isCurved: true,
                                barWidth: 4,
                                color: Colors.indigo,
                                belowBarData: BarAreaData(
                                  show: true,
                                  color: Colors.indigo.withValues(alpha: 0.12),
                                ),
                              ),
                            ],
                          ),
                        );
                      },
                    ),
                  ),
                ),
                const SizedBox(height: 18),
                AppSectionTitle('Recent purchases'),
                purchases.when(
                  loading: () => const AppLoading(),
                  error: (error, _) => AppError(message: error.toString()),
                  data:
                      (items) =>
                          items.isEmpty
                              ? const AppEmpty(
                                title: 'No purchases',
                                message: 'Create your first supplier purchase.',
                              )
                              : Column(
                                children: [
                                  for (final item in items.take(5))
                                    Card(
                                      child: ListTile(
                                        title: Text(item.supplierName),
                                        subtitle: Text(
                                          '${item.invoiceNumber} · '
                                          '${MoneyUtils.formatDate(item.purchaseDate)}',
                                        ),
                                        trailing: Text(
                                          MoneyUtils.format(item.total, 'LKR'),
                                          style: const TextStyle(
                                            fontWeight: FontWeight.bold,
                                          ),
                                        ),
                                      ),
                                    ),
                                ],
                              ),
                ),
                const SizedBox(height: 18),
                AppSectionTitle('Recent payments'),
                payments.when(
                  loading: () => const AppLoading(),
                  error: (error, _) => AppError(message: error.toString()),
                  data:
                      (items) =>
                          items.isEmpty
                              ? const AppEmpty(
                                title: 'No payments',
                                message: 'Record a supplier payment.',
                              )
                              : Column(
                                children: [
                                  for (final item in items.take(5))
                                    Card(
                                      child: ListTile(
                                        title: Text(item.supplierName),
                                        subtitle: Text(
                                          '${item.method} · '
                                          '${MoneyUtils.formatDate(item.date)}',
                                        ),
                                        trailing: Text(
                                          MoneyUtils.format(item.amount, 'LKR'),
                                          style: const TextStyle(
                                            color: Colors.green,
                                            fontWeight: FontWeight.bold,
                                          ),
                                        ),
                                      ),
                                    ),
                                ],
                              ),
                ),
              ],
            ),
      ),
    );
  }
}

class SummaryTile extends StatelessWidget {
  const SummaryTile({
    super.key,
    required this.label,
    required this.value,
    required this.icon,
    required this.color,
  });

  final String label;
  final String value;
  final IconData icon;
  final Color color;

  @override
  Widget build(BuildContext context) {
    return AppCard(
      padding: const EdgeInsets.all(14),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        mainAxisAlignment: MainAxisAlignment.spaceBetween,
        children: [
          Icon(icon, color: color),
          Text(label, style: Theme.of(context).textTheme.bodySmall),
          Text(
            value,
            maxLines: 1,
            overflow: TextOverflow.ellipsis,
            style: Theme.of(
              context,
            ).textTheme.titleMedium?.copyWith(fontWeight: FontWeight.bold),
          ),
        ],
      ),
    );
  }
}
