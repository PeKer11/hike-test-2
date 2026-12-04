export interface Coordinates {
  lat: number;
  lng: number;
}

export interface TimeWindow {
  start: string;
  end: string;
}

export interface Waypoint {
  id: string;
  name: string;
  coordinates: Coordinates;
  required: boolean;
  isStart: boolean;
  isEnd: boolean;
  /** The walk ends here and it is a place to arrive at (a hotel, an address): a finish flag instead of a number. */
  destination?: boolean;
  timeWindow?: TimeWindow;
}
