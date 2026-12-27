import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:supabase_flutter/supabase_flutter.dart';

import '../../providers/app_providers.dart';

final notificationsRepositoryProvider = Provider<NotificationsRepository>(
  (ref) => NotificationsRepository(ref.watch(supabaseProvider)),
);

class UserNotification {
  const UserNotification({
    required this.id,
    required this.title,
    required this.body,
    required this.kind,
    required this.metadata,
    required this.createdAt,
    required this.businessId,
    this.readAt,
  });

  final String id;
  final String title;
  final String body;
  final String kind;
  final Map<String, dynamic> metadata;
  final DateTime createdAt;
  final DateTime? readAt;
  final String? businessId;

  bool get isRead => readAt != null;

  factory UserNotification.fromMap(Map<String, dynamic> map) {
    final metadata = map['metadata'];
    return UserNotification(
      id: map['id'] as String,
      title: map['title'] as String,
      body: map['body'] as String,
      kind: map['kind'] as String,
      metadata:
          metadata is Map
              ? Map<String, dynamic>.from(metadata)
              : const <String, dynamic>{},
      createdAt: DateTime.parse(map['created_at'] as String),
      readAt: DateTime.tryParse(map['read_at'] as String? ?? ''),
      businessId: map['business_id'] as String?,
    );
  }
}

class NotificationsRepository {
  NotificationsRepository(this.client);

  final SupabaseClient client;

  Future<List<UserNotification>> getNotifications() async {
    final rows = await client
        .from('user_notifications')
        .select(
          'id, business_id, title, body, kind, metadata, read_at, created_at',
        )
        .order('created_at', ascending: false);
    return (rows as List)
        .map(
          (row) =>
              UserNotification.fromMap(Map<String, dynamic>.from(row as Map)),
        )
        .toList();
  }

  Future<void> setRead({
    required String notificationId,
    required bool read,
  }) async {
    final userId = client.auth.currentUser?.id;
    if (userId == null) throw StateError('Sign in to update notifications.');
    await client
        .from('user_notifications')
        .update({
          'read_at':
              read ? DateTime.now().toUtc().toIso8601String() : null,
        })
        .eq('id', notificationId)
        .eq('user_id', userId);
  }

  Future<String> acceptInvitation(String invitationId) async {
    final response = await client.rpc(
      'accept_team_invitation',
      params: {'p_invitation': invitationId},
    );
    return response as String;
  }
}
