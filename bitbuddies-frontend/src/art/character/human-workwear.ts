import type { TopStyle } from '../api';

type Cut = readonly string[];
// In front, each piece has its own cut, from the collar to the length of the sheath.
// t/l/h/d give volume to the fabric. a/A/c belong to the secondary color of the clothing.
export const FRONT: Record<TopStyle, Cut> = {
  tshirt:    ['.llsSSldd.','llttddttdd','ltttttttdd','lttaAtttdd','.ltcAttdd.','.ltttttdd.','.ttttddd.'],
  polo:      ['.hhsSShld.','llhhddhtdd','lttlatttdd','ltttdtttdd','.ltttttdd.','.ltttttdd.','.tttttddd.'],
  hoodie:    ['.lldSSddd.','llhdaadddd','lttatcttdd','lttatattdd','lttttttddd','.ldltlddd.','.ddttdddd.','.ttttttdd.'],
  shirt_tie: ['.hhsSShtd.','lhhhAAhtdd','ltttacttdd','ltttActtdd','.lttactdd.','.lttActdd.','.ttttctdd.'],
  sweater:   ['.lldSSdtd.','llttddttdd','lhhhttttdd','AAaaaaaacc','laaaaacccd','.ltttttdd.','.ttddtddd.'],
  jacket:    ['.llsSSldd.','hlhAAcadtd','lthaaactdd','ltdhacatdd','ltthacddtd','ltthacddtd','ltdhacdtdd','.ddd..ddd.'],
  blouse:    ['.hhsSShld.','hhAAaaAhtt','llttActtdd','ltttatttdd','.ltttttdd.','..ltttdd..','.llttttdd.','..tttddd..'],
};
export const BACK: Record<TopStyle, Cut> = {
  tshirt:    ['.llssSSdd.','llhhttttdd','ltttttttdd','ltttttttdd','.ltttttdd.','.lttttddd.','.tttttddd.'],
  polo:      ['.llAAAAcd.','llhhaactdd','ltttttttdd','ltttttttdd','.ltttttdd.','.lttttddd.','.tttttddd.'],
  hoodie:    ['.llhhhtdd.','lllhhttddd','lttlddddtd','ltttdddttd','ltttttttdd','.lttttddd.','.dddddddd.','.ttttttdd.'],
  shirt_tie: ['.lhhhhhtd.','llhtttttdd','ltthhhhddd','ltttdtttdd','.lttdttdd.','.lttttddd.','.tttttddd.'],
  sweater:   ['.lldttddd.','llhtttttdd','lhhhttttdd','AAaaaaaacc','laaaaacccd','.ltttttdd.','.ttddtddd.'],
  jacket:    ['.llhhhhdd.','llhtttttdd','ltthhhhddd','lttttdttdd','lttttdttdd','lttttdttdd','ltttdtdddd','.ddd..ddd.'],
  blouse:    ['.lhhhhhtd.','hlAAaaAAtt','llttltttdd','ltttltttdd','.ltttttdd.','..ltttdd..','.llttttdd.','..tttddd..'],
};
export const SIDE: Record<TopStyle,Cut> = {
  tshirt:    ['.lssSd.','lltttdd','lAtttdd','lttttdd','ltttddd','ltttddd','ttttdd.'],
  polo:      ['.hssSd.','llAAhdd','lAtttdd','lttttdd','ltttddd','ltttddd','ttttdd.'],
  hoodie:    ['.lssSd.','llAdtddd','lAtttddd','latttdd','lttttdd','dltttdd','ddddddd','ttttdd.'],
  shirt_tie: ['.hssSd.','hAAhttd','Actttdd','actttdd','actttdd','lcttddd','ttttdd.'],
  sweater:   ['.lssSd.','lltttdd','hhtttdd','AAaaacc','laaaccd','ltttddd','ttddddd'],
  jacket:    ['.hssSd.','Ahhhtdd','ahhttdd','actttdd','actttdd','acttddd','acttddd','.ttddd.'],
  blouse:    ['.hssSd.','AAahttd','lAtttdd','lttttdd','.ltttdd','.lttdd.','lttttdd','.ttddd.'],
};
