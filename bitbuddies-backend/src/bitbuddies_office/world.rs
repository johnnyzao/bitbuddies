mod routes;

use serde::{Deserialize, Serialize};

pub type Point = [u16; 2];

#[derive(Deserialize)]
pub struct World {
    pub width: u16,
    pub height: u16,
    pub grid: u16,
    street: Street,
    office: Office,
    #[serde(rename = "homeOffice")]
    home_office: Office,
}

#[derive(Deserialize)]
struct Street {
    spawn: Point,
    walkable: Vec<String>,
    buildings: Vec<Building>,
}

#[derive(Deserialize)]
struct Office {
    spawn: Point,
    exit: Point,
    walkable: Vec<String>,
    #[serde(default, rename = "roomWalkable")]
    room_walkable: Vec<Vec<String>>,
}

#[derive(Deserialize, Serialize)]
pub struct Building {
    id: String,
    name: String,
    demo: bool,
    at: Point,
    label: Point,
    rooms: Vec<Room>,
}

#[derive(Deserialize, Serialize)]
struct Room {
    name: String,
    at: Point,
}

#[derive(Serialize)]
pub struct Scene<'a> {
    id: &'a str,
    name: &'a str,
    width: u16,
    height: u16,
    grid: u16,
    spawn: Point,
    exit: Option<Point>,
    walkable: &'a [String],
    #[serde(
        rename = "roomWalkable",
        skip_serializing_if = "<[Vec<String>]>::is_empty"
    )]
    room_walkable: &'a [Vec<String>],
    buildings: &'a [Building],
    rooms: &'a [Room],
    demo: bool,
}

#[derive(Deserialize)]
pub struct RouteRequest {
    scene: String,
    from: Point,
    #[serde(default)]
    room_mask: Option<usize>,
    #[serde(flatten)]
    command: Command,
}

#[derive(Deserialize)]
#[serde(tag = "action", rename_all = "snake_case")]
enum Command {
    Move { to: Point },
    Enter { building: String },
    Leave,
}

#[derive(Serialize)]
pub struct Route<'a> {
    steps: Vec<Point>,
    next: Option<Arrival<'a>>,
}

#[derive(Serialize)]
struct Arrival<'a> {
    scene: &'a str,
    at: Point,
}

impl World {
    pub fn load() -> Self {
        serde_json::from_str(include_str!("../assets/bitbuddies-world-geometry.json"))
            .expect("the approved geometry must match the schema")
    }

    fn building(&self, id: &str) -> Option<&Building> {
        self.street
            .buildings
            .iter()
            .find(|building| building.id == id)
    }

    fn office(&self, building: &Building) -> &Office {
        if building.demo {
            &self.office
        } else {
            &self.home_office
        }
    }

    pub fn scene(&self, id: &str) -> Option<Scene<'_>> {
        let mut scene = Scene {
            id: "rua",
            name: "Portuguese Quarter",
            width: self.width,
            height: self.height,
            grid: self.grid,
            spawn: self.street.spawn,
            exit: None,
            walkable: &self.street.walkable,
            room_walkable: &[],
            buildings: &self.street.buildings,
            rooms: &[],
            demo: false,
        };
        if id != "rua" {
            let building = self.building(id)?;
            let office = self.office(building);
            scene.id = &building.id;
            scene.name = &building.name;
            scene.spawn = office.spawn;
            scene.exit = Some(office.exit);
            scene.walkable = &office.walkable;
            scene.room_walkable = &office.room_walkable;
            scene.buildings = &[];
            scene.rooms = &building.rooms;
            scene.demo = building.demo;
        }
        Some(scene)
    }

    pub fn route(&self, request: RouteRequest) -> Option<Route<'_>> {
        let scene = self.scene(&request.scene)?;
        let street = request.scene == "rua";
        let (destination, next) = match request.command {
            Command::Move { to } => (to, None),
            Command::Enter { building } if street => {
                let building = self.building(&building)?;
                (
                    building.at,
                    Some(Arrival {
                        scene: &building.id,
                        at: self.office(building).spawn,
                    }),
                )
            }
            Command::Leave if !street => {
                let building = self.building(&request.scene)?;
                (
                    self.office(building).exit,
                    Some(Arrival {
                        scene: "rua",
                        at: self.center(building.at),
                    }),
                )
            }
            _ => return None,
        };
        let map = match request.room_mask {
            Some(mask) if !scene.room_walkable.is_empty() => {
                scene.room_walkable.get(mask)?.as_slice()
            }
            _ => scene.walkable,
        };
        let route = self.find_path(map, request.from, destination)?;
        Some(Route { steps: route, next })
    }

    fn center(&self, point: Point) -> Point {
        point.map(|value| value / self.grid * self.grid + self.grid / 2)
    }

    fn find_path(&self, map: &[String], from: Point, to: Point) -> Option<Vec<Point>> {
        routes::Grid::new(map, self.width, self.height, self.grid).walk(from, to)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn all_doors_connect_to_the_street_and_return_to_the_same_threshold() {
        let world = World::load();
        for building in &world.street.buildings {
            let enter = world
                .route(RouteRequest {
                    scene: "rua".into(),
                    from: world.street.spawn,
                    room_mask: None,
                    command: Command::Enter {
                        building: building.id.clone(),
                    },
                })
                .unwrap();
            assert_eq!(enter.steps.last(), Some(&world.center(building.at)));
            let arrival = enter.next.unwrap();
            assert_eq!(arrival.scene, building.id);
            let office = world.office(building);
            assert_eq!(arrival.at, office.spawn);
            let leave = world
                .route(RouteRequest {
                    scene: building.id.clone(),
                    from: arrival.at,
                    room_mask: None,
                    command: Command::Leave,
                })
                .unwrap();
            assert_eq!(leave.steps.last(), Some(&world.center(office.exit)));
            if !building.demo {
                assert!(leave.steps.contains(&[52, 204]));
                assert!(leave.steps.contains(&[12, 324]));
            }
            let street = leave.next.unwrap();
            assert_eq!(street.scene, "rua");
            assert_eq!(street.at, world.center(building.at));
        }
    }

    #[test]
    fn obstacles_and_unknown_scenes_never_accept_movement() {
        let world = World::load();
        for (scene, from, to) in [
            ("teu", world.home_office.spawn, [331, 105]),
            ("teu", world.home_office.spawn, world.office.exit),
            ("rua", world.street.spawn, [220, 80]),
            ("rua", world.street.spawn, [672, 50]),
            ("inexistente", world.street.spawn, [200, 300]),
        ] {
            assert!(
                world
                    .route(RouteRequest {
                        scene: scene.into(),
                        from,
                        room_mask: None,
                        command: Command::Move { to }
                    })
                    .is_none()
            );
        }
    }

    #[test]
    fn vacant_room_reopens_its_floor_without_removing_the_other_rooms_obstacles() {
        let world = World::load();
        let route = |room_mask, to| {
            world.route(RouteRequest {
                scene: "teu".into(),
                from: world.home_office.spawn,
                room_mask: Some(room_mask),
                command: Command::Move { to },
            })
        };
        assert!(route(3, [116, 108]).is_none());
        assert!(route(2, [116, 108]).is_some());
        assert!(route(2, [460, 108]).is_none());
        assert!(route(4, [116, 108]).is_none());
    }
}
