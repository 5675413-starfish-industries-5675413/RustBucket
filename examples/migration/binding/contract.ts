export interface Reading {
  label: string;
  value: number;
  active: boolean;
  note?: string | null;
}
export interface Request {
  readings: Reading[];
  minValue: number;
  calibration?: Array<number | null>;
}
export interface Summary {
  selected: Reading[];
  total: number;
  calibration?: Array<number | null>;
}
export declare function summarize(input: Request): Summary;
