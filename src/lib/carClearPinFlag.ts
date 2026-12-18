// «Quitar el PIN» (specs/car-clear-pin.md R3) stays hidden until migration 0112 is applied, `car-device` is deployed and a car release
// runs the order; then the site is built with VITE_CAR_CLEAR_PIN=1. A module of its own so tests can switch it.
export const CAR_CLEAR_PIN_ENABLED: boolean = import.meta.env.VITE_CAR_CLEAR_PIN === '1'
