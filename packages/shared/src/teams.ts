export interface TeamRoster {
  readonly name: string;
  readonly players: readonly string[];
  readonly bowlers: readonly string[];
}

export interface MatchDefinition {
  readonly id: string;
  readonly name: string;
  readonly shortLabel: string;
  readonly defaultSeed: string;
  readonly oversPerInnings: number;
  readonly teamA: TeamRoster;
  readonly teamB: TeamRoster;
}

export const DEMO_MATCH_ID = "demo";
export const DEMO_MATCH_NAME = "Mumbai Meteors vs Bengaluru Bolts";

export const TEAM_A: TeamRoster = {
  name: "Mumbai Meteors",
  players: [
    "Aarav Rao",
    "Kabir Sen",
    "Rohan Iyer",
    "Vihaan Desai",
    "Karan Malhotra",
    "Siddharth Joshi",
    "Nikhil Verma",
    "Dev Malik",
    "Zain Ali",
    "Ishaan Kapoor",
    "Tarun Nair"
  ],
  bowlers: [
    "Dev Malik",
    "Zain Ali",
    "Ishaan Kapoor",
    "Tarun Nair",
    "Nikhil Verma",
    "Siddharth Joshi"
  ]
};

export const TEAM_B: TeamRoster = {
  name: "Bengaluru Bolts",
  players: [
    "Arjun Nair",
    "Meera Krishnan",
    "Vikram Menon",
    "Pranav Reddy",
    "Aditya Kulkarni",
    "Rishi Bhat",
    "Surya Pillai",
    "Harsh Gowda",
    "Varun Shetty",
    "Omkar Patil",
    "Yash Hegde"
  ],
  bowlers: [
    "Harsh Gowda",
    "Varun Shetty",
    "Omkar Patil",
    "Yash Hegde",
    "Surya Pillai",
    "Rishi Bhat"
  ]
};

export const DELHI_DRAGONS: TeamRoster = {
  name: "Delhi Dragons",
  players: [
    "Reyansh Gupta",
    "Ananya Sharma",
    "Dhruv Khanna",
    "Kunal Chopra",
    "Manav Sethi",
    "Ritvik Bansal",
    "Samir Arora",
    "Gaurav Jain",
    "Tushar Bedi",
    "Parth Gill",
    "Vivek Tomar"
  ],
  bowlers: [
    "Gaurav Jain",
    "Tushar Bedi",
    "Parth Gill",
    "Vivek Tomar",
    "Samir Arora",
    "Ritvik Bansal"
  ]
};

export const CHENNAI_CYCLONES: TeamRoster = {
  name: "Chennai Cyclones",
  players: [
    "Karthik Subramani",
    "Divya Rajan",
    "Senthil Kumar",
    "Harish Venkatesh",
    "Bala Murugan",
    "Prakash Mani",
    "Naveen Sundar",
    "Ajith Narayanan",
    "Deepak Nataraj",
    "Murali Shankar",
    "Gokul Raj"
  ],
  bowlers: [
    "Ajith Narayanan",
    "Deepak Nataraj",
    "Murali Shankar",
    "Gokul Raj",
    "Naveen Sundar",
    "Prakash Mani"
  ]
};

export const KOLKATA_COMETS: TeamRoster = {
  name: "Kolkata Comets",
  players: [
    "Sayan Banerjee",
    "Riya Chatterjee",
    "Sourav Ghosh",
    "Arko Mukherjee",
    "Debjit Roy",
    "Tanmoy Das",
    "Anirban Sen",
    "Subham Bose",
    "Rituparno Saha",
    "Koustav Mitra",
    "Niladri Paul"
  ],
  bowlers: [
    "Subham Bose",
    "Rituparno Saha",
    "Koustav Mitra",
    "Niladri Paul",
    "Anirban Sen",
    "Tanmoy Das"
  ]
};

export const HYDERABAD_HAWKS: TeamRoster = {
  name: "Hyderabad Hawks",
  players: [
    "Farhan Siddiqui",
    "Neha Rao",
    "Sandeep Varma",
    "Kiran Teja",
    "Shravan Goud",
    "Mahesh Naidu",
    "Imran Mirza",
    "Teja Prasad",
    "Ashwin Reddy",
    "Chaitanya Rao",
    "Rafiq Ahmed"
  ],
  bowlers: [
    "Teja Prasad",
    "Ashwin Reddy",
    "Chaitanya Rao",
    "Rafiq Ahmed",
    "Imran Mirza",
    "Mahesh Naidu"
  ]
};

export const MATCH_CATALOG: readonly MatchDefinition[] = [
  {
    id: DEMO_MATCH_ID,
    name: DEMO_MATCH_NAME,
    shortLabel: "MUM vs BLR",
    defaultSeed: "krikbuzz-demo-2026",
    oversPerInnings: 20,
    teamA: TEAM_A,
    teamB: TEAM_B
  },
  {
    id: "delhi-chennai",
    name: "Delhi Dragons vs Chennai Cyclones",
    shortLabel: "DEL vs CHN",
    defaultSeed: "krikbuzz-delhi-chennai-2026",
    oversPerInnings: 20,
    teamA: DELHI_DRAGONS,
    teamB: CHENNAI_CYCLONES
  },
  {
    id: "kolkata-hyderabad",
    name: "Kolkata Comets vs Hyderabad Hawks",
    shortLabel: "KOL vs HYD",
    defaultSeed: "krikbuzz-kolkata-hyderabad-2026",
    oversPerInnings: 20,
    teamA: KOLKATA_COMETS,
    teamB: HYDERABAD_HAWKS
  }
];

export function getMatchDefinition(
  matchId: string
): MatchDefinition | undefined {
  return MATCH_CATALOG.find((m) => m.id === matchId);
}

export function getMatchTeams(matchId: string): {
  teamA: TeamRoster;
  teamB: TeamRoster;
} {
  const found = getMatchDefinition(matchId);
  if (found) return { teamA: found.teamA, teamB: found.teamB };
  return { teamA: TEAM_A, teamB: TEAM_B };
}

export const ALL_CATALOG_PLAYERS: readonly string[] = Array.from(
  new Set(
    MATCH_CATALOG.flatMap((m) => [...m.teamA.players, ...m.teamB.players])
  )
);
