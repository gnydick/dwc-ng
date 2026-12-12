import ModelCollection from "../ModelCollection";
import HeaterModel from "./HeaterModel";
import ModelObject, { live } from "../ModelObject";
import HeaterMonitor from "./HeaterMonitor";

export enum HeaterState {
    off = "off",
    standby = "standby",
    active = "active",
    fault = "fault",
    tuning = "tuning",
    offline = "offline"
}

export class Heater extends ModelObject {
    @live active: number = 0;
    @live avgPwm: number = 0;
    @live current: number = -273.15;
    @live extrPwmBoost: number | null = null;
    @live extrTempBoost: number | null = null;
    max: number = 285;
    maxBadReadings: number = 3;
    maxHeatingFaultTime: number = 5;
    maxTempExcursion: number = 15;
    min: number = -10;
    readonly model: HeaterModel = new HeaterModel();
    readonly monitors: ModelCollection<HeaterMonitor> = new ModelCollection(HeaterMonitor);
    sensor: number = -1;
    @live standby: number = 0;
    @live state: HeaterState = HeaterState.off;
}

export default Heater
