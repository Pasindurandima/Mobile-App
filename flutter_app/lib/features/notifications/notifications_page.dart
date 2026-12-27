import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:intl/intl.dart';

import '../../core/widgets/app_widgets.dart';
import 'notifications_repository.dart';

final userNotificationsProvider = FutureProvider<List<UserNotification>>((ref) {
  return ref.watch(notificationsRepositoryProvider).getNotifications();
});

class NotificationsPage extends ConsumerStatefulWidget {
  const NotificationsPage({super.key});

  @override
  ConsumerState<NotificationsPage> createState() => _NotificationsPageState();
}

class _NotificationsPageState extends ConsumerState<NotificationsPage> {
  final Set<String> _busyIds = {};

  @override
  Widget build(BuildContext context) {
    final notifications = ref.watch(userNotificationsProvider);
    return DefaultTabController(
      length: 2,
      child: Scaffold(
        appBar: AppBar(
          title: const Text('Notifications'),
          bottom: const TabBar(
            tabs: [
              Tab(text: 'All'),
              Tab(text: 'Unread'),
            ],
          ),
        ),
        body: notifications.when(
          loading: () => const AppLoading(label: 'Loading notifications...'),
          error: (error, _) => AppError(
            message: error.toString(),
            onRetry: () => ref.invalidate(userNotificationsProvider),
          ),
          data: (items) {
            if (items.isEmpty) {
              return const AppEmpty(
                title: 'You’re all caught up',
                message: 'New activity and team invitations will appear here.',
              );
            }
            return TabBarView(
              children: [
                _NotificationList(
                  items: items,
                  busyIds: _busyIds,
                  onMarkRead: _markRead,
                  onAcceptInvitation: _acceptInvitation,
                  onRefresh: _refresh,
                ),
                _NotificationList(
                  items: items.where((item) => !item.isRead).toList(),
                  busyIds: _busyIds,
                  onMarkRead: _markRead,
                  onAcceptInvitation: _acceptInvitation,
                  onRefresh: _refresh,
                  emptyTitle: 'No unread notifications',
                  emptyMessage: 'You have read all your notifications.',
                ),
              ],
            );
          },
        ),
      ),
    );
  }

  Future<void> _refresh() async {
    await ref.refresh(userNotificationsProvider.future);
  }

  Future<void> _markRead(UserNotification item) async {
    await _runAction(item.id, () async {
      await ref
          .read(notificationsRepositoryProvider)
          .setRead(notificationId: item.id, read: true);
      ref.invalidate(userNotificationsProvider);
    });
  }

  Future<void> _acceptInvitation(UserNotification item) async {
    final invitationId = item.metadata['invitation_id'] as String?;
    if (invitationId == null || invitationId.isEmpty) {
      _showMessage('This invitation is missing its identifier.');
      return;
    }
    await _runAction(item.id, () async {
      await ref
          .read(notificationsRepositoryProvider)
          .acceptInvitation(invitationId);
      ref.invalidate(userNotificationsProvider);
      _showMessage('Invitation accepted. You now have access to the business.');
    });
  }

  Future<void> _runAction(
    String id,
    Future<void> Function() action,
  ) async {
    setState(() => _busyIds.add(id));
    try {
      await action();
    } catch (error) {
      _showMessage(error.toString());
    } finally {
      if (mounted) setState(() => _busyIds.remove(id));
    }
  }

  void _showMessage(String message) {
    if (mounted) {
      ScaffoldMessenger.of(
        context,
      ).showSnackBar(SnackBar(content: Text(message)));
    }
  }
}

class _NotificationList extends StatelessWidget {
  const _NotificationList({
    required this.items,
    required this.busyIds,
    required this.onMarkRead,
    required this.onAcceptInvitation,
    required this.onRefresh,
    this.emptyTitle = 'No notifications yet',
    this.emptyMessage = 'New activity will appear here.',
  });

  final List<UserNotification> items;
  final Set<String> busyIds;
  final ValueChanged<UserNotification> onMarkRead;
  final ValueChanged<UserNotification> onAcceptInvitation;
  final Future<void> Function() onRefresh;
  final String emptyTitle;
  final String emptyMessage;

  @override
  Widget build(BuildContext context) {
    if (items.isEmpty) {
      return AppEmpty(title: emptyTitle, message: emptyMessage);
    }
    return RefreshIndicator(
      onRefresh: onRefresh,
      child: ListView.separated(
        padding: const EdgeInsets.all(16),
        itemCount: items.length,
        separatorBuilder: (_, _) => const SizedBox(height: 8),
        itemBuilder: (context, index) {
          final item = items[index];
          final isBusy = busyIds.contains(item.id);
          final invitationId = item.metadata['invitation_id'];
          final canAccept =
              item.kind == 'team_invitation' &&
              invitationId is String &&
              invitationId.isNotEmpty;
          return Card(
            color:
                item.isRead
                    ? null
                    : Theme.of(context).colorScheme.primaryContainer,
            child: Padding(
              padding: const EdgeInsets.fromLTRB(16, 10, 8, 10),
              child: Row(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Padding(
                    padding: const EdgeInsets.only(top: 5, right: 12),
                    child: Icon(
                      item.isRead
                          ? Icons.notifications_none
                          : Icons.notifications_active_outlined,
                    ),
                  ),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Row(
                          children: [
                            Expanded(
                              child: Text(
                                item.title,
                                style: Theme.of(context).textTheme.titleSmall
                                    ?.copyWith(fontWeight: FontWeight.bold),
                              ),
                            ),
                            Text(
                              item.isRead ? 'Read' : 'Unread',
                              style: Theme.of(context).textTheme.labelSmall,
                            ),
                          ],
                        ),
                        const SizedBox(height: 4),
                        Text(item.body),
                        const SizedBox(height: 6),
                        Text(
                          DateFormat.yMMMd().add_jm().format(
                            item.createdAt.toLocal(),
                          ),
                          style: Theme.of(context).textTheme.bodySmall,
                        ),
                        if (canAccept && !item.isRead) ...[
                          const SizedBox(height: 8),
                          FilledButton.tonal(
                            onPressed:
                                isBusy ? null : () => onAcceptInvitation(item),
                            child:
                                isBusy
                                    ? const SizedBox(
                                      height: 18,
                                      width: 18,
                                      child: CircularProgressIndicator(
                                        strokeWidth: 2,
                                      ),
                                    )
                                    : const Text('Accept invitation'),
                          ),
                        ],
                      ],
                    ),
                  ),
                  if (!item.isRead)
                    IconButton(
                      tooltip: 'Mark as read',
                      onPressed:
                          isBusy ? null : () => onMarkRead(item),
                      icon: const Icon(Icons.mark_email_read_outlined),
                    ),
                ],
              ),
            ),
          );
        },
      ),
    );
  }
}
