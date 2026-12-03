use std::collections::{BTreeMap, BTreeSet, HashMap};

const MAX_LABEL_COMPONENTS: usize = 17;
const EXIT_ANIMATION_MS: u64 = 30_000;

#[derive(Default)]
struct ReversedPath<'a> {
    visits: usize,
    parents: HashMap<&'a str, usize>,
}

/// Count paths sharing a suffix once, then use the first unique suffix of each room.
pub(super) fn labels<'a>(ids: impl Iterator<Item = &'a str>) -> HashMap<String, String> {
    let segments = |id: &'a str| id.rsplit(['/', '\\']).filter(|part| !part.is_empty());
    let mut index = vec![ReversedPath::default()];
    let ids = ids.collect::<Vec<_>>();
    for id in &ids {
        let mut branch = 0;
        for part in segments(id).take(MAX_LABEL_COMPONENTS) {
            branch = match index[branch].parents.get(part) {
                Some(&existing) => existing,
                None => {
                    let new = index.len();
                    index[branch].parents.insert(part, new);
                    index.push(ReversedPath::default());
                    new
                }
            };
            index[branch].visits += 1;
        }
    }

    ids.into_iter()
        .map(|id| {
            let mut used = Vec::new();
            let mut branch = 0;
            for part in segments(id).take(MAX_LABEL_COMPONENTS) {
                used.push(part);
                branch = index[branch].parents[part];
                if index[branch].visits == 1 {
                    break;
                }
            }
            used.reverse();
            let label = if used.is_empty() {
                id.to_owned()
            } else {
                used.join("/")
            };
            (id.to_owned(), label)
        })
        .collect()
}

#[derive(Default)]
pub(super) struct SeatingIndex {
    assigned: HashMap<String, (usize, u64)>,
    exiting: BTreeSet<(u64, usize)>,
    vacancies: BTreeSet<usize>,
    frontier: usize,
}

impl SeatingIndex {
    pub(super) fn reconcile(&mut self, projects: &BTreeMap<String, String>, now: u64) {
        let waiting = &mut self.exiting;
        self.assigned.retain(|id, assignment| {
            let remains = projects.contains_key(id);
            if !remains {
                waiting.insert((now.saturating_add(EXIT_ANIMATION_MS), assignment.0));
            }
            remains
        });
        while let Some(&(time, slot)) = self.exiting.first() {
            if time > now {
                break;
            }
            self.exiting.pop_first();
            self.vacancies.insert(slot);
        }
        for id in projects.keys() {
            if self.assigned.contains_key(id) {
                continue;
            }
            let slot = if let Some(slot) = self.vacancies.pop_first() {
                slot
            } else {
                let slot = self.frontier;
                self.frontier += 1;
                slot
            };
            self.assigned.insert(id.clone(), (slot, now));
        }
    }

    pub(super) fn assignment(&self, id: &str) -> (usize, u64) {
        self.assigned[id]
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn labels_use_only_the_suffix_needed_and_leave_alias_resolution_to_the_office() {
        let ids = [
            "/north/client/app",
            "C:\\south\\client\\app",
            "/z/app",
            "/app",
            "/tools",
            "//",
        ];
        let named = labels(ids.into_iter());
        let actual = ids.map(|id| named[id].as_str());
        assert_eq!(
            actual,
            [
                "north/client/app",
                "south/client/app",
                "z/app",
                "app",
                "tools",
                "//"
            ]
        );
    }

    #[test]
    fn exiting_rooms_cannot_give_up_their_slot_until_the_animation_finishes() {
        let mut index = SeatingIndex::default();
        let office = |rooms: &[&str]| {
            rooms
                .iter()
                .map(|id| (id.to_string(), format!("/{id}")))
                .collect()
        };
        index.reconcile(&office(&["north", "west"]), 100);
        assert_eq!(index.assignment("north"), (0, 100));
        assert_eq!(index.assignment("west"), (1, 100));
        index.reconcile(&office(&["east", "west"]), 200);
        assert_eq!(index.assignment("east"), (2, 200));
        index.reconcile(&office(&["east", "south", "west"]), 30_199);
        assert_eq!(index.assignment("south"), (3, 30_199));
        index.reconcile(&office(&["east", "north", "south", "west"]), 30_200);
        assert_eq!(index.assignment("north"), (0, 30_200));
        assert_eq!(index.assignment("west"), (1, 100));
    }
}
