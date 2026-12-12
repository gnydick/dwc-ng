import ModelObject, { live } from "../ModelObject";
import ModelCollection from "../ModelCollection";
import Accelerometer from "./Accelerometer";
import AnalogSensor from "./AnalogSensor";
import Endstop from "./Endstop";
import FilamentMonitor from "./FilamentMonitors";
import Probe from "./Probe";

export class GpInputPort extends ModelObject {
    @live value: number = 0;
}

export class Sensors extends ModelObject {
    readonly accelerometers: ModelCollection<Accelerometer | null> = new ModelCollection(Accelerometer);
    @live readonly analog: ModelCollection<AnalogSensor | null> = new ModelCollection(AnalogSensor);
    @live readonly endstops: ModelCollection<Endstop | null> = new ModelCollection(Endstop);
    @live readonly filamentMonitors: ModelCollection<FilamentMonitor | null> = new ModelCollection(FilamentMonitor);
    @live readonly gpIn: ModelCollection<GpInputPort | null> = new ModelCollection(GpInputPort);
    @live readonly probes: ModelCollection<Probe | null> = new ModelCollection(Probe);
}

export default Sensors

export * from "./FilamentMonitors";
export * from "./Accelerometer";
export * from "./AnalogSensor";
export * from "./Endstop";
export * from "./Probe";
