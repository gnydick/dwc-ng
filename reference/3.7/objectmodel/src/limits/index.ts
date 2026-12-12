import ModelObject, { verbose } from "../ModelObject";

export class Limits extends ModelObject {
    @verbose axes: number | null = null;
    @verbose axesPlusExtruders: number | null = null;
    @verbose bedHeaters: number | null = null;
    @verbose boards: number | null = null;
    @verbose chamberHeaters: number | null = null;
    @verbose drivers: number | null = null;
    @verbose driversPerAxis: number | null = null;
    @verbose extruders: number | null = null;
    @verbose extrudersPerTool: number | null = null;
    @verbose fans: number | null = null;
    @verbose gpInPorts: number | null = null;
    @verbose gpOutPorts: number | null = null;
    @verbose heaters: number | null = null;
    @verbose heatersPerTool: number | null = null;
    @verbose ledStrips: number | null = null;
    @verbose monitorsPerHeater: number | null = null;
    @verbose portsPerHeater: number | null = null;
    @verbose reportedAxes: number | null = null;
    @verbose restorePoints: number | null = null;
    @verbose sensors: number | null = null;
    @verbose spindles: number | null = null;
    @verbose tools: number | null = null;
    @verbose trackedObjects: number | null = null;
    @verbose triggers: number | null = null;
    @verbose volumes: number | null = null;
    @verbose workplaces: number | null = null;
    @verbose zProbeProgramBytes: number | null = null;
    @verbose zProbes: number | null = null;
}

export default Limits
