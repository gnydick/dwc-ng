import ModelObject, { verbose } from "../ModelObject";

export class Directories extends ModelObject {
    @verbose filaments: string = "0:/filaments/";
    @verbose firmware: string = "0:/firmware/";
    @verbose gCodes: string = "0:/gcodes/";
    @verbose macros: string = "0:/macros/";
    @verbose menu: string = "0:/menu/";
    system: string = "0:/sys/";
    web: string = "0:/www/";
}

export default Directories
