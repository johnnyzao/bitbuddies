use super::Point;
use std::collections::BTreeSet;

const STRAIGHT: usize = 20;
const CORNER: usize = 7;
const BANDS: usize = STRAIGHT + CORNER + 1;
const STEPS: [(isize, isize); 4] = [(1, 0), (-1, 0), (0, 1), (0, -1)];

#[derive(Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
struct Arrival {
    square: usize,
    heading: usize,
}

impl Arrival {
    fn index(self) -> usize {
        self.square * 5 + self.heading
    }
}

struct Wave {
    bands: [BTreeSet<Arrival>; BANDS],
    cost: usize,
    size: usize,
}

impl Wave {
    fn new(start: Arrival) -> Self {
        let mut bands = std::array::from_fn(|_| BTreeSet::new());
        bands[0].insert(start);
        Self {
            bands,
            cost: 0,
            size: 1,
        }
    }

    fn relax(&mut self, arrival: Arrival, old: usize, new: usize) {
        if old != usize::MAX && self.bands[old % BANDS].remove(&arrival) {
            self.size -= 1;
        }
        if self.bands[new % BANDS].insert(arrival) {
            self.size += 1;
        }
    }

    fn next(&mut self) -> Option<(usize, Arrival)> {
        while self.size > 0 {
            if let Some(arrival) = self.bands[self.cost % BANDS].pop_first() {
                self.size -= 1;
                return Some((self.cost, arrival));
            }
            self.cost += 1;
        }
        None
    }
}

pub(super) struct Grid<'a> {
    rows: &'a [String],
    width: u16,
    height: u16,
    cell: u16,
    columns: usize,
}

impl<'a> Grid<'a> {
    pub(super) fn new(rows: &'a [String], width: u16, height: u16, cell: u16) -> Self {
        Self {
            rows,
            width,
            height,
            cell,
            columns: usize::from(width / cell),
        }
    }

    fn square(&self, [x, y]: Point) -> Option<usize> {
        (x < self.width && y < self.height)
            .then(|| usize::from(y / self.cell) * self.columns + usize::from(x / self.cell))
    }

    fn center(&self, square: usize) -> Point {
        let x = (square % self.columns) as u16;
        let y = (square / self.columns) as u16;
        [x, y].map(|v| v * self.cell + self.cell / 2)
    }

    fn open(&self, square: usize) -> bool {
        self.rows
            .get(square / self.columns)
            .and_then(|row| row.as_bytes().get(square % self.columns))
            == Some(&b'.')
    }

    fn neighbors(&self, square: usize) -> impl Iterator<Item = Arrival> + '_ {
        let (x, y) = (square % self.columns, square / self.columns);
        STEPS
            .into_iter()
            .enumerate()
            .filter_map(move |(heading, (dx, dy))| {
                let x = x.checked_add_signed(dx)?;
                let y = y.checked_add_signed(dy)?;
                if x >= self.columns || y >= usize::from(self.height / self.cell) {
                    return None;
                }
                let square = y * self.columns + x;
                self.open(square).then_some(Arrival { square, heading })
            })
    }

    pub(super) fn walk(&self, from: Point, to: Point) -> Option<Vec<Point>> {
        let origin = self.square(from).filter(|&square| self.open(square))?;
        let goal = self.square(to).filter(|&square| self.open(square))?;
        let start = Arrival {
            square: origin,
            heading: STEPS.len(),
        };
        let mut wave = Wave::new(start);
        let mut cost = vec![usize::MAX; usize::from(self.height / self.cell) * self.columns * 5];
        let mut parent = vec![None; cost.len()];
        cost[start.index()] = 0;
        // The edge weights fit within one revolution of the circular frontier.
        // On equal totals, prefer the lower-cost predecessor and then its heading.
        while let Some((spent, here)) = wave.next() {
            if here.square == goal {
                let mut path = Vec::new();
                let mut trace = here;
                while let Some(previous) = parent[trace.index()] {
                    path.push(self.center(trace.square));
                    trace = previous;
                }
                if !path.is_empty() && from != self.center(origin) {
                    path.push(self.center(origin));
                }
                path.reverse();
                return Some(path);
            }
            for next in self.neighbors(here.square) {
                let turn = here.heading != STEPS.len() && here.heading != next.heading;
                let candidate = spent + STRAIGHT + usize::from(turn) * CORNER;
                let key = next.index();
                if candidate < cost[key] {
                    wave.relax(next, cost[key], candidate);
                    cost[key] = candidate;
                    parent[key] = Some(here);
                }
            }
        }
        None
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn connects_cells_without_stepping_on_walls_and_aligns_an_offset_origin() {
        let rows = ["....", ".##.", "...."].map(str::to_owned);
        let grid = Grid::new(&rows, 32, 24, 8);
        let path = grid.walk([1, 1], [29, 21]).unwrap();
        assert_eq!(
            path,
            [[4, 4], [4, 12], [4, 20], [12, 20], [20, 20], [28, 20]]
        );
        assert_eq!(grid.walk([1, 1], [7, 7]), Some(vec![]));
        assert_eq!(grid.walk([1, 1], [12, 12]), None);
        assert_eq!(grid.walk([32, 1], [7, 7]), None);
    }
}
