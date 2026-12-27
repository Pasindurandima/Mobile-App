import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:supabase_flutter/supabase_flutter.dart';

import '../../providers/app_providers.dart';

final teamRepositoryProvider = Provider<TeamRepository>(
  (ref) => TeamRepository(ref.watch(supabaseProvider)),
);

class TeamMember {
  const TeamMember({
    required this.userId,
    required this.role,
    required this.status,
    required this.joinedAt,
    this.name,
    this.email,
  });

  final String userId;
  final String role;
  final String status;
  final DateTime? joinedAt;
  final String? name;
  final String? email;

  factory TeamMember.fromMap(Map<String, dynamic> map) {
    final profile = map['profiles'] as Map?;
    return TeamMember(
      userId: map['user_id'] as String,
      role: map['role'] as String,
      status: map['status'] as String,
      joinedAt: DateTime.tryParse(map['joined_at'] as String? ?? ''),
      name: profile?['full_name'] as String?,
      email: profile?['email'] as String?,
    );
  }
}

class TeamInvitation {
  const TeamInvitation({
    required this.id,
    required this.email,
    required this.role,
    required this.createdAt,
    required this.expiresAt,
  });

  final String id;
  final String email;
  final String role;
  final DateTime? createdAt;
  final DateTime? expiresAt;

  factory TeamInvitation.fromMap(Map<String, dynamic> map) =>
      TeamInvitation(
        id: map['id'] as String,
        email: map['invited_email'] as String,
        role: map['role'] as String,
        createdAt: DateTime.tryParse(map['created_at'] as String? ?? ''),
        expiresAt: DateTime.tryParse(map['expires_at'] as String? ?? ''),
      );
}

class TeamRepository {
  TeamRepository(this.client);

  final SupabaseClient client;

  Future<List<TeamMember>> getMembers(String businessId) async {
    final rows = await client
        .from('business_members')
        .select('user_id, role, status, joined_at, profiles(full_name, email)')
        .eq('business_id', businessId)
        .eq('status', 'active')
        .order('joined_at');
    return (rows as List)
        .map(
          (row) => TeamMember.fromMap(Map<String, dynamic>.from(row as Map)),
        )
        .toList();
  }

  Future<List<TeamInvitation>> getInvitations(String businessId) async {
    final rows = await client
        .from('team_invitations')
        .select('id, invited_email, role, created_at, expires_at')
        .eq('business_id', businessId)
        .eq('status', 'pending')
        .order('created_at', ascending: false);
    return (rows as List)
        .map(
          (row) =>
              TeamInvitation.fromMap(Map<String, dynamic>.from(row as Map)),
        )
        .toList();
  }

  Future<String?> getMyRole(String businessId) async {
    final userId = client.auth.currentUser?.id;
    if (userId == null) return null;
    final row = await client
        .from('business_members')
        .select('role')
        .eq('business_id', businessId)
        .eq('user_id', userId)
        .eq('status', 'active')
        .maybeSingle();
    return row?['role'] as String?;
  }

  Future<void> invite({
    required String businessId,
    required String email,
    required String role,
  }) async {
    await client.rpc(
      'create_team_invitation',
      params: {
        'p_business': businessId,
        'p_email': email.trim().toLowerCase(),
        'p_role': role,
      },
    );
  }

  Future<void> setMemberRole({
    required String businessId,
    required String userId,
    required String role,
  }) async {
    await client.rpc(
      'set_team_member_role',
      params: {
        'p_business': businessId,
        'p_user': userId,
        'p_role': role,
      },
    );
  }

  Future<void> removeMember({
    required String businessId,
    required String userId,
  }) async {
    await client.rpc(
      'remove_team_member',
      params: {'p_business': businessId, 'p_user': userId},
    );
  }

  Future<void> revokeInvitation(String invitationId) async {
    await client.rpc(
      'revoke_team_invitation',
      params: {'p_invitation': invitationId},
    );
  }
}
