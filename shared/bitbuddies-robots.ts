export const ROBOT_MODELS = {
  bitbuddies: 'BitBuddies',
  latina: 'Latina',
  lume: 'Lume',
  austral: 'BitBuddies Austral',
  'dobra-solar': 'Dobra Solar',
  arco: 'Arco',
} as const;

export type RobotModel = keyof typeof ROBOT_MODELS;
