export interface Interval {
  start: number;
  end: number;
}

export interface Detection {
  silence: boolean;
  line: string;
  bounding: boolean;
  from: number;
  to: number;
  previous?: number;
  finish: boolean;
}

export interface Transition {
  segment?: Interval;
  previous?: number;
}

export declare function detect(input: Detection): Transition;
