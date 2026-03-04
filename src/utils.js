//import d3 for colour mapping
import * as d3 from "d3-scale"
import { interpolateInferno, interpolateRdBu } from "d3-scale-chromatic" //Inferno for dark purple-orange, RdBU for red-blue

//Create temperature scale for T1 and T2
export function createTemperatureScale(min, max) {
  return d3.scaleSequential(interpolateInferno)
    .domain([min, max])
}

// Create temperature scale for delta T
export function createDeltaScale(min, max) {
  return d3.scaleSequential(interpolateRdBu)
    .domain([max, min])
}

//Pythagoras :)
export function distance(a, b) {
  return Math.sqrt(
    (a.x - b.x) ** 2 +
    (a.y - b.y) ** 2 +
    (a.z - b.z) ** 2
  )
}