// Verification specification for the 12 adversarial payloads against firestore.rules
export const DIRTY_DOZEN_CASES = [
  { name: 'unauthenticated_read', expect: 'PERMISSION_DENIED', path: '/users/user-1' },
  { name: 'unverified_email_write', expect: 'PERMISSION_DENIED', path: '/users/user-1' },
  { name: 'cross_user_block_read', expect: 'PERMISSION_DENIED', path: '/users/victim/blocks/blk-1' },
  { name: 'spoofed_owner_id', expect: 'PERMISSION_DENIED', path: '/users/attacker/blocks/blk-1' },
  { name: 'shadow_field_injection', expect: 'PERMISSION_DENIED', path: '/users/user-1/projects/proj-1' },
  { name: 'invalid_doc_id_length', expect: 'PERMISSION_DENIED', path: '/users/user-1/blocks/' + 'a'.repeat(130) },
  { name: 'forged_timestamp', expect: 'PERMISSION_DENIED', path: '/users/user-1' },
  { name: 'mutate_immutable_owner', expect: 'PERMISSION_DENIED', path: '/users/user-1/projects/proj-1' },
  { name: 'invalid_status_enum', expect: 'PERMISSION_DENIED', path: '/users/user-1/blocks/blk-1' },
  { name: 'invalid_duration_bounds', expect: 'PERMISSION_DENIED', path: '/users/user-1/blocks/blk-1' },
  { name: 'oversized_calendar_array', expect: 'PERMISSION_DENIED', path: '/users/user-1' },
  { name: 'root_users_list_denied', expect: 'PERMISSION_DENIED', path: '/users' },
] as const;
