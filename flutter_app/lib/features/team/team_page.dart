import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../core/widgets/app_widgets.dart';
import '../../providers/app_providers.dart';
import 'team_repository.dart';

final teamMembersProvider =
    FutureProvider.family<List<TeamMember>, String>((ref, businessId) {
      return ref.watch(teamRepositoryProvider).getMembers(businessId);
    });

final teamInvitationsProvider =
    FutureProvider.family<List<TeamInvitation>, String>((ref, businessId) {
      return ref.watch(teamRepositoryProvider).getInvitations(businessId);
    });

final teamMyRoleProvider = FutureProvider.family<String?, String>((
  ref,
  businessId,
) {
  return ref.watch(teamRepositoryProvider).getMyRole(businessId);
});

class TeamPage extends ConsumerWidget {
  const TeamPage({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final selectedBusiness = ref.watch(selectedBusinessProvider);
    return selectedBusiness.when(
      loading: () => const Scaffold(body: AppLoading()),
      error: (error, _) => Scaffold(body: AppError(message: error.toString())),
      data: (businessId) {
        if (businessId == null) {
          return const Scaffold(
            body: AppEmpty(
              title: 'Choose a business',
              message: 'Select a business before managing its team.',
            ),
          );
        }
        return _TeamWorkspace(businessId: businessId);
      },
    );
  }
}

class _TeamWorkspace extends ConsumerWidget {
  const _TeamWorkspace({required this.businessId});

  final String businessId;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final role = ref.watch(teamMyRoleProvider(businessId));
    final canManage = role.valueOrNull == 'owner' || role.valueOrNull == 'admin';
    return DefaultTabController(
      length: 2,
      child: Scaffold(
        appBar: AppBar(
          title: const Text('Team'),
          bottom: const TabBar(
            tabs: [
              Tab(text: 'Members'),
              Tab(text: 'Invitations'),
            ],
          ),
          actions: [
            if (canManage)
              IconButton(
                tooltip: 'Invite a team member',
                onPressed: () => _showInviteDialog(context, ref),
                icon: const Icon(Icons.person_add_alt_1_outlined),
              ),
          ],
        ),
        body: role.when(
          loading: () => const AppLoading(label: 'Checking team access...'),
          error: (error, _) => AppError(
            message: error.toString(),
            onRetry: () => ref.invalidate(teamMyRoleProvider(businessId)),
          ),
          data: (myRole) {
            if (myRole == null) {
              return const AppError(
                message: 'You are not an active member of this business.',
              );
            }
            return TabBarView(
              children: [
                _MembersTab(
                  businessId: businessId,
                  canManage: canManage,
                  actorRole: myRole,
                ),
                _InvitationsTab(
                  businessId: businessId,
                  canManage: canManage,
                ),
              ],
            );
          },
        ),
      ),
    );
  }
}

class _MembersTab extends ConsumerWidget {
  const _MembersTab({
    required this.businessId,
    required this.canManage,
    required this.actorRole,
  });

  final String businessId;
  final bool canManage;
  final String actorRole;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final members = ref.watch(teamMembersProvider(businessId));
    return members.when(
      loading: () => const AppLoading(label: 'Loading team members...'),
      error: (error, _) => AppError(
        message: error.toString(),
        onRetry: () => ref.invalidate(teamMembersProvider(businessId)),
      ),
      data: (items) {
        if (items.isEmpty) {
          return const AppEmpty(
            title: 'No active members',
            message: 'Active business members will appear here.',
          );
        }
        return RefreshIndicator(
          onRefresh: () => ref.refresh(teamMembersProvider(businessId).future),
          child: ListView.separated(
            padding: const EdgeInsets.all(16),
            itemCount: items.length,
            separatorBuilder: (_, _) => const SizedBox(height: 8),
            itemBuilder: (context, index) {
              final member = items[index];
              final displayName =
                  member.name?.trim().isNotEmpty == true
                      ? member.name!.trim()
                      : member.email?.trim().isNotEmpty == true
                      ? member.email!.trim()
                      : 'Member ${member.userId.substring(0, 8)}';
              return Card(
                child: ListTile(
                  leading: CircleAvatar(
                    child: Text(displayName.substring(0, 1).toUpperCase()),
                  ),
                  title: Text(displayName),
                  subtitle: Text(
                    [
                      member.role,
                      if (member.email?.isNotEmpty == true) member.email!,
                    ].join(' · '),
                  ),
                  trailing:
                      canManage && member.role != 'owner'
                          ? PopupMenuButton<String>(
                            tooltip: 'Manage member',
                            onSelected: (action) {
                              if (action == 'role') {
                                _changeRole(
                                  context,
                                  ref,
                                  member,
                                  actorRole,
                                );
                              } else if (action == 'remove') {
                                _removeMember(context, ref, member);
                              }
                            },
                            itemBuilder:
                                (context) => [
                                  const PopupMenuItem(
                                    value: 'role',
                                    child: Text('Change role'),
                                  ),
                                  const PopupMenuItem(
                                    value: 'remove',
                                    child: Text('Remove from business'),
                                  ),
                                ],
                          )
                          : const Icon(Icons.verified_user_outlined),
                ),
              );
            },
          ),
        );
      },
    );
  }
}

class _InvitationsTab extends ConsumerWidget {
  const _InvitationsTab({
    required this.businessId,
    required this.canManage,
  });

  final String businessId;
  final bool canManage;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final invitations = ref.watch(teamInvitationsProvider(businessId));
    return invitations.when(
      loading: () => const AppLoading(label: 'Loading invitations...'),
      error: (error, _) => AppError(
        message: error.toString(),
        onRetry: () => ref.invalidate(teamInvitationsProvider(businessId)),
      ),
      data: (items) {
        if (items.isEmpty) {
          return AppEmpty(
            title: 'No pending invitations',
            message:
                canManage
                    ? 'Invite a registered user to give them access to this business.'
                    : 'There are no invitations awaiting a response.',
            action:
                canManage
                    ? OutlinedButton.icon(
                      onPressed: () => _showInviteDialog(context, ref),
                      icon: const Icon(Icons.person_add_alt_1_outlined),
                      label: const Text('Invite member'),
                    )
                    : null,
          );
        }
        return RefreshIndicator(
          onRefresh: () =>
              ref.refresh(teamInvitationsProvider(businessId).future),
          child: ListView.separated(
            padding: const EdgeInsets.all(16),
            itemCount: items.length,
            separatorBuilder: (_, _) => const SizedBox(height: 8),
            itemBuilder: (context, index) {
              final invitation = items[index];
              return Card(
                child: ListTile(
                  leading: const CircleAvatar(
                    child: Icon(Icons.mail_outline),
                  ),
                  title: Text(invitation.email),
                  subtitle: Text(
                    '${invitation.role} · expires ${_formatDate(invitation.expiresAt)}',
                  ),
                  trailing:
                      canManage
                          ? IconButton(
                            tooltip: 'Revoke invitation',
                            onPressed: () => _revokeInvitation(
                              context,
                              ref,
                              invitation,
                            ),
                            icon: const Icon(Icons.cancel_outlined),
                          )
                          : null,
                ),
              );
            },
          ),
        );
      },
    );
  }
}

Future<void> _showInviteDialog(BuildContext context, WidgetRef ref) async {
  final businessId = await ref.read(selectedBusinessProvider.future);
  if (businessId == null || !context.mounted) return;
  final emailController = TextEditingController();
  var role = 'staff';
  final formKey = GlobalKey<FormState>();
  final result = await showDialog<(String, String)>(
    context: context,
    builder:
        (dialogContext) => StatefulBuilder(
          builder:
              (context, setDialogState) => AlertDialog(
                title: const Text('Invite a member'),
                content: Form(
                  key: formKey,
                  child: Column(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      TextFormField(
                        controller: emailController,
                        keyboardType: TextInputType.emailAddress,
                        decoration: const InputDecoration(
                          labelText: 'Account email',
                          prefixIcon: Icon(Icons.email_outlined),
                        ),
                        validator: (value) {
                          final email = value?.trim() ?? '';
                          return RegExp(r'^[^@\s]+@[^@\s]+\.[^@\s]+$')
                                  .hasMatch(email)
                              ? null
                              : 'Enter a valid email address';
                        },
                      ),
                      const SizedBox(height: 12),
                      DropdownButtonFormField<String>(
                        initialValue: role,
                        decoration: const InputDecoration(labelText: 'Role'),
                        items: const [
                          DropdownMenuItem(value: 'admin', child: Text('Admin')),
                          DropdownMenuItem(value: 'staff', child: Text('Staff')),
                          DropdownMenuItem(value: 'viewer', child: Text('Viewer')),
                        ],
                        onChanged:
                            (value) => setDialogState(
                              () => role = value ?? 'staff',
                            ),
                      ),
                    ],
                  ),
                ),
                actions: [
                  TextButton(
                    onPressed: () => Navigator.pop(dialogContext),
                    child: const Text('Cancel'),
                  ),
                  FilledButton(
                    onPressed: () {
                      if (formKey.currentState?.validate() ?? false) {
                        Navigator.pop(
                          dialogContext,
                          (emailController.text.trim(), role),
                        );
                      }
                    },
                    child: const Text('Send invitation'),
                  ),
                ],
              ),
        ),
  );
  emailController.dispose();
  if (result == null || !context.mounted) return;
  await _performTeamAction(
    context,
    ref,
    () => ref.read(teamRepositoryProvider).invite(
      businessId: businessId,
      email: result.$1,
      role: result.$2,
    ),
    'Invitation created.',
    businessId,
  );
}

Future<void> _changeRole(
  BuildContext context,
  WidgetRef ref,
  TeamMember member,
  String actorRole,
) async {
  final choices =
      actorRole == 'owner'
          ? const ['admin', 'staff', 'viewer']
          : const ['staff', 'viewer'];
  final selected = await showDialog<String>(
    context: context,
    builder:
        (dialogContext) => SimpleDialog(
          title: Text('Change ${member.name ?? member.email ?? 'member'} role'),
          children: [
            for (final choice in choices)
              SimpleDialogOption(
                onPressed: () => Navigator.pop(dialogContext, choice),
                child: Row(
                  children: [
                    if (choice == member.role)
                      const Icon(Icons.check, size: 18)
                    else
                      const SizedBox(width: 18),
                    const SizedBox(width: 8),
                    Text(choice),
                  ],
                ),
              ),
          ],
        ),
  );
  if (selected == null || selected == member.role || !context.mounted) return;
  await _performTeamAction(
    context,
    ref,
    () => ref.read(teamRepositoryProvider).setMemberRole(
      businessId: ref.read(selectedBusinessProvider).valueOrNull!,
      userId: member.userId,
      role: selected,
    ),
    'Member role updated.',
    ref.read(selectedBusinessProvider).valueOrNull!,
  );
}

Future<void> _removeMember(
  BuildContext context,
  WidgetRef ref,
  TeamMember member,
) async {
  final confirmed = await showDialog<bool>(
    context: context,
    builder:
        (dialogContext) => AlertDialog(
          title: const Text('Remove team member?'),
          content: Text(
            'Remove ${member.name ?? member.email ?? 'this member'} from this business? '
            'They will lose access immediately.',
          ),
          actions: [
            TextButton(
              onPressed: () => Navigator.pop(dialogContext, false),
              child: const Text('Cancel'),
            ),
            FilledButton(
              onPressed: () => Navigator.pop(dialogContext, true),
              child: const Text('Remove'),
            ),
          ],
        ),
  );
  final businessId = ref.read(selectedBusinessProvider).valueOrNull;
  if (confirmed != true || businessId == null || !context.mounted) return;
  await _performTeamAction(
    context,
    ref,
    () => ref.read(teamRepositoryProvider).removeMember(
      businessId: businessId,
      userId: member.userId,
    ),
    'Member removed.',
    businessId,
  );
}

Future<void> _revokeInvitation(
  BuildContext context,
  WidgetRef ref,
  TeamInvitation invitation,
) async {
  final confirmed = await showDialog<bool>(
    context: context,
    builder:
        (dialogContext) => AlertDialog(
          title: const Text('Revoke invitation?'),
          content: Text('The invitation for ${invitation.email} will be revoked.'),
          actions: [
            TextButton(
              onPressed: () => Navigator.pop(dialogContext, false),
              child: const Text('Keep invitation'),
            ),
            FilledButton(
              onPressed: () => Navigator.pop(dialogContext, true),
              child: const Text('Revoke'),
            ),
          ],
        ),
  );
  final businessId = ref.read(selectedBusinessProvider).valueOrNull;
  if (confirmed != true || businessId == null || !context.mounted) return;
  await _performTeamAction(
    context,
    ref,
    () => ref.read(teamRepositoryProvider).revokeInvitation(invitation.id),
    'Invitation revoked.',
    businessId,
  );
}

Future<void> _performTeamAction(
  BuildContext context,
  WidgetRef ref,
  Future<void> Function() action,
  String successMessage,
  String businessId,
) async {
  try {
    await action();
    ref.invalidate(teamMembersProvider(businessId));
    ref.invalidate(teamInvitationsProvider(businessId));
    ref.invalidate(teamMyRoleProvider(businessId));
    if (context.mounted) {
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text(successMessage)),
      );
    }
  } catch (error) {
    if (context.mounted) {
      ScaffoldMessenger.of(
        context,
      ).showSnackBar(SnackBar(content: Text(_errorMessage(error))));
    }
  }
}

String _formatDate(DateTime? date) {
  if (date == null) return 'soon';
  final local = date.toLocal();
  return '${local.year}-${local.month.toString().padLeft(2, '0')}-${local.day.toString().padLeft(2, '0')}';
}

String _errorMessage(Object error) {
  final message = error.toString();
  return message.startsWith('Exception: ')
      ? message.substring('Exception: '.length)
      : message;
}
