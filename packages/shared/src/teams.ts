export interface TeamRoster {
  readonly name: string;
  readonly players: readonly string[];
  readonly bowlers: readonly string[];
}

export const DEMO_MATCH_ID = "demo-match";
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
