// Gallery metadata for the painted BitBuddies models and their PNG editions.
const finishes = ["wood", "white", "dark"];
const officeFabrics = ["black", "blue", "red", "green", "gray"];
const directions = ["up", "down", "left", "right"];

const rooms = [
  ["office", "Office", "floor", [
    ["desk", "Desk", { variants: finishes, details: 6 }],
    ["desk_back", "Desk (rear view)", { variants: finishes, details: 4 }],
    ["office_chair", "Office chair", { variants: officeFabrics }],
    ["office_chair_front", "Office chair (front view)", { variants: officeFabrics }],
    ["bookshelf", "Bookshelf", { details: 4 }],
    ["binder_shelf", "Binder shelf", { details: 4 }],
    ["filing_cabinet", "Filing cabinet"],
    ["printer", "Printer"],
    ["trash_bin", "Waste bin"],
    ["meeting_table", "Meeting table", { details: 2 }],
    ["stool", "Stool"],
    ["floor_lamp", "Floor lamp"],
    ["water_cooler", "Water cooler"],
    ["glass_partition", "Glass partition", { variants: ["h", "v", "end"] }],
  ]],
  ["wall", "Walls and architecture", "wall", [
    ["whiteboard", "Whiteboard"],
    ["window", "Window"],
    ["clock", "Clock"],
    ["poster", "Poster", { variants: ["code", "coffee", "rocket", "cat", "bug", "ship_it"] }],
    ["painting", "Coastal painting", { details: 2 }],
    ["tv", "Wall-mounted TV"],
    ["light_switch", "Light switch", { variants: ["on", "off"] }],
    ["elevator", "Lift", { frames: 5 }],
    ["door_frame", "Door frame"],
    ["sign", "Office sign"],
    ["mirror", "Mirror"],
    ["shelf_wall", "Wall shelf", { details: 3 }],
  ]],
  ["kitchen", "Kitchen", "floor", [
    ["counter", "Kitchen counter", { variants: ["plain", "drawers"] }],
    ["counter_sink", "Kitchen sink counter"],
    ["coffee_machine", "Coffee machine", { frames: 2 }],
    ["microwave", "Microwave"],
    ["fridge", "Fridge"],
    ["vending_machine", "Vending machine"],
    ["cafe_table", "Café table"],
    ["cafe_chair", "Café chair", { variants: directions }],
  ]],
  ["lounge", "Lounge", "floor", [
    ["sofa", "Sofa", { variants: ["down", "up"] }],
    ["armchair", "Armchair", { variants: directions }],
    ["coffee_table", "Coffee table", { details: 2 }],
    ["pingpong_table", "Table tennis"],
    ["beanbag", "Beanbag", { variants: ["red", "blue", "yellow", "green"] }],
    ["arcade", "Arcade cabinet"],
  ]],
  ["reception", "Reception", "floor", [
    ["reception_desk", "Reception desk"],
    ["bench", "Bench"],
  ]],
  ["restroom", "Restrooms", "floor", [
    ["toilet_stall", "Restroom stall", { frames: 2 }],
    ["sink", "Washbasin"],
  ]],
  ["plants", "Plants", "floor", [
    ["plant_small", "Small potted plant", { variants: ["fern", "succulent", "flower"], details: 3 }],
    ["plant_tall", "Tall potted plant", { variants: ["palm", "ficus", "monstera", "bonsai"], details: 3 }],
  ]],
];

export const families = rooms.map(([id, title]) => ({ id, title }));
export const furniture = rooms.flatMap(([family, , mount, models]) =>
  models.map(([kind, title, { variants = [null], frames = 1, details = 1 } = {}]) => ({
    kind, title, family, mount, options: variants, states: frames, seeds: details,
    count: variants.length * frames * details,
  })));
