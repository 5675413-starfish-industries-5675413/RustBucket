export interface Query {
  query: string;
  values: string[];
}
export interface Scores {
  scores: number[];
}
export declare function scoreOptions(input: Query): Scores;
