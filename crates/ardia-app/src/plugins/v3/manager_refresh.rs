use std::sync::Arc;

use super::Manager;

impl Manager {
    pub fn refresh_official_catalog_in_background(self: &Arc<Self>) {
        if self.config.isolated || crate::plugins::marketplace::official_key_ring().is_empty() {
            return;
        }
        let weak = Arc::downgrade(self);
        let data_dir = self.config.data_dir.clone();
        let spawned = crate::counted::thread_under(
            "ardia-plugins-official-catalog",
            crate::counted::token(),
            move || match crate::plugins::marketplace::fetch_official_catalog(&data_dir) {
                Ok(official) => {
                    if let Some(manager) = weak.upgrade()
                        && !manager.closing()
                    {
                        manager.programs.set_official(official);
                        manager.env.changed();
                    }
                }
                Err(problem) => {
                    log::warn!(target: "ardia_app::plugins::v3", "official catalog refresh failed, keeping the verified pin: {problem}");
                }
            },
        );
        if spawned.is_err() {
            log::warn!(target: "ardia_app::plugins::v3", "couldn't start the official catalog refresh");
        }
    }
}
