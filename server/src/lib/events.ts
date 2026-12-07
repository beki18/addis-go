import { EventEmitter } from 'node:events';

export const events = new EventEmitter();
events.setMaxListeners(200);

export interface RideRequestEvent {
  requestId: number;
  fromLocationId?: number;
  toLocationId?: number;
  customerId?: number;
}
export interface BidEvent {
  requestId: number;
  customerId: number;
}
export interface MatchedEvent {
  requestId: number;
  tripId: number;
  driverId: number;
  customerId: number;
}
export interface TripEvent {
  tripId: number;
  customerId: number;
  driverId: number;
}
export interface UserEvent {
  ticketId: number;
  userId: number;
}
export interface SosEvent {
  tripId: number;
  customerId: number;
  driverId: number;
}
