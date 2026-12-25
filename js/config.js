// Online progress saving (Supabase). Leave both empty to keep progress on the device only.
// The key here is the "publishable" (anon) key, which is meant to be public: the database rules
// in source/supabase-setup.sql are what stop one person reading another's progress.
// NEVER put the "secret" / "service_role" key here.
export const config = {
  url: "https://pfwytauzzpnzjpwcspqw.supabase.co",
  key: "sb_publishable_qb6IyA-ZH6sRJPb6VBogCA_9pukDHp3",
};
