# Introduction

GCodes are a widely used machine control language. They are human readable and editable. This page describes the RepRapFirmware supported GCodes. RepRapFirmware follows the philosophy of "GCode everywhere"; in essence, the user's or an external program's interaction with the firmware should be through GCodes. There are GCodes for all supported control and configuration inputs along with status and debugging information.

RepRapFirmware GCodes were originally based on the information from the <a href="http://reprap.org/wiki/G-code" class="is-external-link" target="_blank" rel="noreferrer">RepRap wiki GCode page</a>. There are some GCodes listed on that page that are not implemented in RepRapFirmware. More details can be found on the <a href="/User_manual/Reference/Gcodes_not_implemented" class="is-internal-link is-valid-page" target="_blank">GCodes not implemented</a> page.

# GCode and RepRapFirmware

A typical piece of GCode sent to a machine running RepRapFirmware might look like this (the meaning of these codes, and more, is explained below on this page):\
\

``` cblock
G10 P0 S195 R175
T0
G1 X100 Y100 Z0.3 F3000
G1 X100.4 Y99.3 E0.23 F600
...many 1000s more lines...
```

## GCode Everywhere

A design philosophy of RepRapFirmware is "GCode everywhere"; what this means is explained in this subsection.

The GCode can originate from a number of sources:

- Sent over USB (for example from <a href="http://www.pronterface.com/" class="is-external-link" target="_blank" rel="noreferrer">Pronterface</a>)
- Sent by the <a href="/User_manual/Reference/Duet_Web_Control_Manual" class="is-internal-link is-valid-page" target="_blank">Duet Web Control (DWC)</a> Interface
- Sent by an external controller such as the <a href="/Duet3D_hardware/Accessories/PanelDue" class="is-internal-link is-valid-page" target="_blank">PanelDue</a> or <a href="/Duet3D_hardware/Accessories/DuetScreen" class="is-internal-link is-valid-page" target="_blank">Duet Screen</a>

In all cases the GCode could:

- be entered by the user one line at a time, for example during configuration or testing
- be sent by the User Interface (Pronterface, Web Interface or PanelDue) in response to the user pressing buttons
- originate from <a href="/User_manual/Tuning/Macros" class="is-internal-link is-valid-page" target="_blank">Macros</a> that are triggered on startup, on certain events (such as error conditions), or called by the user or UI.
- be from a GCode file (GCode files are normally stored on the on-board or external SD card).

A key difference from other 3D printer firmwares is not employing a separate command set (other than GCodes) to configure the printer. To that end RepRapFirmware has a large collection of configuration GCodes that allow the behaviour of the machine to be controlled. For some examples of when these GCodes are employed, have a look at these wiki pages:

- <a href="/User_manual/Machine_configuration/Configuration_cartesian" class="is-internal-link is-valid-page" target="_blank">Configuring RepRapFirmware for a Cartesian printer</a>
- <a href="/User_manual/Machine_configuration/Configuration_linear_delta" class="is-internal-link is-valid-page" target="_blank">Configuring RepRapFirmware for a Linear Delta printer</a>
- <a href="/User_manual/Machine_configuration/Configuration_coreXY" class="is-internal-link is-valid-page" target="_blank">Configuring RepRapFirmware for a CoreXY printer</a>
- <a href="/User_manual/Machine_configuration/Configuration_IDEX" class="is-internal-link is-valid-page" target="_blank">Configuring RepRapFirmware for an IDEX printer</a>
- <a href="/User_manual/Connecting_hardware/Heaters_tuning" class="is-internal-link is-valid-page" target="_blank">Tuning the heater temperature control</a>
- <a href="/User_manual/Connecting_hardware/Z_probe_auto_probing" class="is-internal-link is-valid-page" target="_blank">Setting up automatic probing of the print bed</a>
- <a href="/User_manual/Connecting_hardware/Motors_servos" class="is-internal-link is-valid-page" target="_blank">Connecting hobby servos and DC motors</a>
- <a href="/User_manual/Connecting_hardware/IO_GPIO" class="is-internal-link is-valid-page" target="_blank">Controlling unused IO pins</a>

The advantage of "GCode everywhere" is that the same commands can be sent from any of the GCode sources; whether they originate from the user, a UI, a macro or a file, they will generate the same response from the firmware. This greatly improves the ease and power of firmware configuration and operation.

# GCode Structure

This section explains the elements that make up a GCode command.

## Command Order

The general rule on command order in config.g is: don't try to change the parameters of anything that you haven't already created and doesn't exist by default.

For example:

- Don't refer to any axis letter or extruder number that you haven't created using M584 (except that XYZ already exist by default)
- Don't refer to any temperature sensor in M950 or M106 before you create it using M308
- Don't refer to a heater in M307, M140, M141, M143 or M563 before you create it using M950
- Don't refer to a fan in M106 before you create it using M950
- Don't refer to a tool in G10, M567 or M568 before you create it using M563

## Comments

GCode comments begin at a semicolon, and end at the end of the line:\
\

``` cblock
T0 ; This is a comment
G92 E0
;So is this
G28
```

In CNC mode only (<a href="/User_manual/Reference/Gcodes/M453" class="is-internal-link is-valid-page" target="_blank">M453</a>), comments can be enclosed in a **single** pair of parentheses, e.g. `(comment)`. Comments cannot include double or nested parentheses, e.g. `(comment (a bit more comment))`, and they must start and end on the same line. This complies with NIST GCode interpreter guidelines.\
\

``` cblock
G28 (here come the axes to be homed) X Y
```

Comments and white space will be ignored by RepRapFirmware when executing the GCode.

## Fields

A RepRap GCode is a list of fields that are separated by white spaces or line breaks. A field can be interpreted as a command, parameter, or for any other special purpose. It consists of one letter directly followed by a number, or can be only a stand-alone letter (Flag). The letter gives information about the meaning of the field (see the list below in this section). Numbers can be *integers* (128) or *fractional* numbers (12.42), depending on context. For example, an X coordinate can take integers (**X175**) or fractionals (**X17.62**), but selecting extruder number 2.76 would make no sense. In this description, the numbers in the fields are represented by **nnn** as a placeholder.

In RepRapFirmware 3.01 and later, instead of a number you may use an expression enclosed in braces, for example {2+2}. See <a href="/User_manual/Reference/Gcode_meta_commands" class="is-internal-link is-valid-page" target="_blank">GCode Meta Commands</a> for details of the supported expression types.

In RepRapFirmware, some parameters can be followed by more than one number, with a colon used to separate them. Typically this is used to specify extruder parameters, with one value provided per extruder. If only one value is provided where a value is needed for each extruder, then that value is applied to all extruders.

| Letter | Meaning |
|:---|:---|
| Gnnn | Standard GCode command, such as move to a point |
| Mnnn | RepRap-defined command, such as turn on a cooling fan |
| Tnnn | Select tool nnn. In RepRap, a tool is typically associated with a nozzle, which may be fed by one or more extruders. |
| Snnn | Command parameter, such as time in seconds; temperatures |
| Pnnn | Command parameter, such as time in milliseconds; proportional (Kp) in PID Tuning |
| Xnnn | X coordinate, usually to move to. This can be an Integer or Fractional number. |
| Ynnn | Y coordinate, usually to move to. This can be an Integer or Fractional number. |
| Znnn | Z coordinate, usually to move to. This can be an Integer or Fractional number. |
| U,V,W | Additional axis coordinates |
| A,B,C | Additional axis coordinates in some commands, used for various purposes in others |
| Dnnn | Parameter - used for diameter; derivative (Kd) in PID Tuning; drive number; or additional axis |
| Innn | Parameter - X-offset in arc move; integral (Ki) in PID Tuning |
| Jnnn | Parameter - Y-offset in arc move |
| K n | Typically used for Z probe number |
| Hnnn | Parameter - usually used for a heater number |
| Fnnn | Feedrate in mm per minute. (Speed of print head movement) |
| Rnnn | Parameter - used for temperatures |
| Qnnn | Parameter - usually a frequency |
| Ennn | Length of filament to move through the extruder. This is exactly like X, Y and Z, but for the length of filament to consume. Where a tool has more than one extruder drive then Ennn:nnn:nnn etc. is supported to allow for the individual movement of each to be controlled directly |
| Nnnn | Line number. Optional |
| \*nnn | Checksum. Used to check for communications errors. Optional |

### Case sensitivity

The original NIST GCode standard requires GCode interpreters to be case-insensitive, except for characters in comments. However, not all 3D printer firmwares conform to this and some recognise uppercase command letters and parameters only.

RepRapFirmware version 1.19 and later is case-insensitive, except for characters within quoted strings. RepRapFirmware version 1.18 and earlier accept only uppercase letters for command and parameter letters.

### Quoted strings

In RepRapFirmware, quoted strings are permitted anywhere a string parameter is expected. This allows file names, WiFi passwords etc. to contain spaces, semicolons and other characters that would otherwise not be permitted. Double-quote characters are used to delimit the string, and any double-quote character within the string must be repeated.

Unfortunately, many GCode sender programs convert all characters to uppercase and don't provide any means to disable this feature. Therefore, within a quoted-string, the single-quote character is used as a flag to force the following character to lowercase. If you want to include a single quote character in the string, use two single quote characters to represent one single quote character.

Example: to add SSID MYROUTER with password ABCxyz;" 123 to the WiFi network list, use command:\
\

``` cblock
M587 S"MYROUTER" P"ABCxyz;"" 123"
```

or if you can't send lowercase characters:\
\

``` cblock
M587 S"MYROUTER" P"ABC'X'Y'Z;"" 123"
```

### Checking

This is an optional feature that is seldom used as GCode files are normally printed from the on-board SD card.

#### N: Line number

Example: N123

If present, the line number should be the first field in a line. For GCode stored in files on SD cards the line number is usually omitted.

Each line takes its line number from the N field at the start of the line. A line without an N field gets the previous line number plus 1.

RepRapFirmware does not check that line numbers are consecutive, and does not ask the host to resend a line.

The line number is used in error messages and is shown in the object model field inputs\[\].lineNumber.

#### \*: CRC

From RRF version 3.4

Example:\
\

``` cblock
N100 G0 X100 F6000*51369
```

If present, the CRC should be the last field in a line, but before a comment. For GCode stored in files on SD cards the CRC is usually omitted.

The CRC is appended in decimal and it must always be 5 digits.

If checking is supported, the firmware checks the CRC against a locally-computed value. If the CRCs differ, or the line has no checksum when M575 requires one, the line is discarded without being executed, and no reply is sent.

**Method**

Compute a <a href="https://en.wikipedia.org/wiki/Cyclic_redundancy_check#Polynomial_representations" class="is-external-link" target="_blank" rel="noreferrer">CRC16-CCITT</a> with initial value zero. Polynomial is x<sup>16+x</sup>12+x^5+1.

You can test your calculation using this <a href="https://crccalc.com/?crc=N100%20G0%20X100%20F6000&amp;method=CRC-16/XMODEM&amp;datatype=ascii&amp;outtype=dec" class="is-external-link" target="_blank" rel="noreferrer">online tool</a>

#### \*: Checksum

It is recommended to use a CRC. Checksum usage is described below for legacy reasons.

Example: \*71

If present, the checksum should be the last field in a line, but before a comment. For GCode stored in files on SD cards the checksum is usually omitted.

If checking is supported, the RepRap firmware checks the checksum against a locally-computed value and, if they differ, discards the line without executing it or sending a reply.

**Method**

Example: N123 \[...GCode in here...\] \*71

The firmware checks the line number and the checksum.

You can leave both of these out - RepRapFirmware will still work, but it won't do checking. A checksum or CRC is recognised only when the line also has a line number. On a port that requires a checksum or CRC (see the M575 S parameter), RRF discards a line that has none. See <a href="https://forum.duet3d.com/topic/15134/" class="is-external-link" target="_blank" rel="noreferrer">this forum thread</a> for an example of usage, in this case sending GCode to the PanelDue port without disabling checksums.

The checksum "cs" for a GCode string "cmd" (including its line number) is computed by xor-ing the bytes in the string up to and not including the \* character as follows:\
\

``` cblock
int cs = 0;
for(i = 0; cmd[i] != '*' && cmd[i] != NULL; i++)
 cs = cs ^ cmd[i];
cs &= 0xff; // Defensive programming...
```

and the value is appended as a decimal integer to the command after the \* character.

Checksums provide poor protection against data corruption. RRF 3.4 and later allow a 16-bit CRC to be used instead.

## Conditional execution, loops, and other command words

In RepRapFirmware 3.01 and later, if the line begins with a recognised keyword (optionally preceded by N and a line number, and/or space or tab characters) then that whole line of GCode is interpreted as a meta-command. Recognised keywords are:

**abort break continue echo elif else global if set skip var while**

See <a href="/User_manual/Reference/Gcode_meta_commands" class="is-internal-link is-valid-page" target="_blank">GCode Meta Commands</a> for details of these commands.

A line that does not start with one of these keywords must start with command letter G, M or T or be empty apart from white space and comments. Exception: when in CNC or Laser mode, if a line does not start with a G, M or T command but nevertheless has other fields, and the previous line that included a command was a G0, G1, G2 or G3 command, then the previous command will be repeated with values from the new fields. This is to support GCode generated for CNC machines.

## Multiple commands on a single line

RepRapFirmware allows multiple G- and M-commands to be included in a single line. Each occurrence of G or M on the line that is preceded by a space or tab character and is not inside a quoted string or a meta command starts a new command. In RRF 3.2 and later, the space or tab character is not required.

**Important**: a command that invokes a macro file (such as G28, G29, G32 and M98) must be the last command in that line of GCode, because any following commands on the same line will not be executed. A T (tool change) command must be on a line by itself.

## Command queueing

RepRapFirmware stores regular G0, G1, G2 and G3 movement commands in a 'move queue' internally for execution, equivalent to a look-ahead buffer. These commands are acknowledged when they are placed in the queue. This means that there is no appreciable delay before a command is acknowledged unless the move queue is full, and that sequences of line segments can be plotted without coming to a stop between one and the next.

Some non-movement commands are also queued when executed from a job file or a macro, in a 'deferred command queue'. This operates in parallel to the 'move queue', and together the two queues operate as a single logical queue, and generally can be considered as one queue.

Non-movement commands behave like this:

- Some commands wait for all movement to stop. This applies to configuration commands such as M93, M906, M201, M569 etc., commands that do probing, G4, M400, and T commands. In most (but not all) cases, when configuration commands are used in reporting-only mode if that is supported (i.e. with no parameters or a reduced set of parameters), they don't wait for movement to stop.
- Some are always executed immediately.
- Some commands may be put in a queue to delay their execution until the most recent movement command from the same input channel has completed. This only happens if the command comes from a File channel (i.e. it is in a job file) and its parameters do not contain any expressions, i.e. there are no parameter values in { }. The M-commands this applies to are: M3 and M5 when not in laser mode; M4, M42, M104, M106, M107, M117, M140, M141, M144, M150 (when the LED strip does not require movement to stop), M280, M300 and M568. The only G command this applies to is G10 and only if it does not contain the L parameter and does contain at least one P, R or S parameter and no axis letter parameter.

As soon as one of these commands is received it is acknowledged and stored locally in the queue. If the queue is full, then the acknowledgement is delayed until space for storage in the queue is available. PC host programs rely on this for flow control when the controller electronics does not support device level flow control.

**Notes**

- Commands are queued when executed from a job file or a macro.
- All moves are always queued, except for homing/probing moves which are special.
- G4/M400 finishes all moves in the current queue and thus clears the queue. RRF 3.5 and later support multiple queues on some boards, which run independently.
- M595 can be used to increase the move queue length.
- When a non-queued command is received, it is stored but not acknowledged to the host until the queue is exhausted and then the command has been executed.
- If a command that is usually queued contains a parameter that is an OM expression enclosed in `{ }` then the command is not queued because the value of the OM expression is liable to change, and there isn't a suitable context to evaluate it in if it were to be queued.
- Meta commands such as echo are never queued.
- When M555 P6 is used to select nanoDLP compatibility mode, no commands are queued.

## Filenames and Paths

- '0:/' is the root of the on-board SD card in standalone mode; the equivalent folder in SBC mode is '/opt/dsf/sd/'.

- If there is a second SD card slot in the machine then its root is '1:/'.

- Long file names (e.g. longer than 8.3 format) are supported; file names with spaces are supported.

- Full paths, including all directories and subdirectories, are limited to 120 characters. e.g.:

  ``` cblock
  0:/gcodes/0123456789/012.gcode
  ```

  counts as 30 characters

- See <a href="/User_manual/RepRapFirmware/SD_card" class="is-internal-link is-valid-page">SD card</a> for a full explanation of the SD card structure.

## Live editing

As a general rule, any G or M command can be sent at any time. This means all settings can be changed 'on the fly', i.e. while printing. This does not take into account logical considerations, or individual prerequisites for individual commands. For example, sending new values for M566 'jerk', M201 'acceleration', or M203 'max speed' while printing is a great way to tune these values. However, while it is theoretically possible to change M563 'define a tool' *while* printing, it's probably *not a good idea*.

## GCodes not implemented

For a list of GCodes that may be found in other firmwares/CNC control software which are not implemented in RepRapFirmware, see <a href="/User_manual/Reference/Gcodes_not_implemented" class="is-internal-link is-valid-page" target="_blank">GCodes not implemented</a>.

## Custom GCodes

In RepRapFirmware 2.03 and later, you can create custom GCodes, so long as the GCode is not already implemented. If you try to execute a G- or M-command that RRF does not implement, it will execute a system macro of that name if it exists. For example, if you send G40 then it will execute /sys/G40.g if it exists; and if you send M5000 then it will execute /sys/M5000.g if it exists.

In RRF 3.4 and later this extends to G- and M-commands with fractional numbers, for example if you send M55.6 then RRF will look for file "0:/sys/M55.6.g".

## Command Length

The maximum length of a GCode command including the command itself and all parameters is 255 characters. Comments are not counted, and if a line holds more than one command, the limit applies to the whole line.

# G-commands

## G0: Rapid move

Same as G1 except as follows:

- When in Laser or CNC mode, the move is executed at the maximum feedrate available. The F parameter (if present) is ignored.
- In some architectures such as Scara and Polar the move will not necessarily be in a straight line.

See 'G1: Controlled linear move' for usage.

## G1: Controlled linear move

### Usage

- G0 Xnnn Ynnn Znnn Ennn Fnnn Snnn Hnnn
- G1 Xnnn Ynnn Znnn Ennn Fnnn Snnn Hnnn

### Parameters

- *Not all parameters need to be used, but at least one of XYZEF must be used*
- **Xnnn** The position to move to on the X axis
- **Ynnn** The position to move to on the Y axis
- **Znnn** The position to move to on the Z axis
- **Ennn** The amount to extrude between the starting point and ending point <sup>1</sup>
- **Fnnn** The feedrate per minute of the move between the starting point and ending point (if supplied)
- **Hnnn** Move type
- **Snnn**
  - In **RRF 3.5 and later**, the S parameter is used to set laser power, when switched into Laser mode (see <a href="/User_manual/Reference/Gcodes/M452" class="is-internal-link is-valid-page" target="_blank">M452</a>), and is otherwise ignored; its use for defining move type is not supported, use 'H' parameter instead.
  - In **RRF 3.5.0** and later, in the form **Snnn:nnn:...**, it is additionally used for laser raster clustering, see S parameter description below.
- **Rn** Return to the coordinates stored in restore point \#n (see <a href="/User_manual/Reference/Gcodes/G60" class="is-internal-link is-valid-page" target="_blank">G60</a>). Any X, Y, Z and other axis parameters in the command are used as offsets from the stored position. Axes not mentioned are not moved, so use offset 0 for axes you want to restore to the stored value. For example, G1 R2 X0 Y0 Z2 will move to 2mm above the position stored in restore point 2 (i.e. after a toolchange).
- **Pnnnn** (supported only in some builds of RepRapFirmware) IOBITS parameter. Defines the states of output pins while this command is executed. See the M670 command.

<sup>1</sup>Where a tool has more than one extruder drive then Ennn:nnn:nnn etc. is supported to allow for the individual movement of each to be controlled directly. This overrides the extruder mix ratio set with M567

### Examples

\

``` cblock
G0 X12               ; (move to 12mm on the X axis)
G0 F1500             ; (Set the feedrate to 1500mm/minute)
G1 X90.6 Y13.8 E22.4 ; (Move to 90.6mm on the X axis and 13.8mm on the Y axis while extruding 22.4mm of material)
G1 E10:10:5:0:0 F300 ; with a tool that has 5 extruder drives, extrude 10mm on drive 0, 10mm on drive 1, 5mm on drive 2 and 0mm on drives 3 and 4.
```

### Notes

RepRapFirmware treats G0 and G1 in the same way **except** as follows:

- On SCARA and similar architectures that normally require linear motion to be approximated by short segments, a single continuous non-segmented movement will be used if this can be done without the print head dropping below the current Z height.
- In Laser and CNC mode, G0 moves are executed at the maximum feedrate available, to comply with the NIST GCode standard. This feedrate is set by the M203 command.
- RRF maintains a flag for feedrate (F parameter). For all G1/2/3 moves (and G0 moves in FDM mode) the following is true:
  - Each input channel (SD card, USB, http, telnet etc.) has its own flag for feedrate.
  - At the end of running config.g at startup, the flag state is copied to all input channels. If no feedrate is specified in config.g, the default of 3000mm/min (50mm/s) is used.
  - The feedrate stored by the flag is used if the next G0/1/2/3 command doesn't include an F parameter.
  - The flag state is saved when a macro starts and is restored when a macro ends.
- In RRF 3.7 and later, in all machine modes, an absolute G0 or G1 move with no H parameter to a position that the machine cannot reach (as defined by the M208 axis limits, the kinematics and the bed radius if applicable) is an error. RRF does not execute the move. It aborts the job file or macro that contains the command, and any job file or macro that called it. A relative move of this kind is limited to the reachable area, unless `M564 R0` is used. In RRF 3.6 and earlier, in FDM mode, RRF limited both absolute and relative moves to the reachable area and executed them without a warning; in Laser and CNC mode both were errors.

#### G0/G1 H and S parameter

The meaning of the H parameter is as follows:

- **H0** no special action (default)
- **H1** terminate the move when the endstop switch is triggered and set the axis position to the axis limit defined by M208. On delta printers, H1 also selects individual motor mode as for H2. Normally used with relative motor coordinates (see G91).
- **H2** Individual motor mode. X refers to the X motor or motors, Y refers to the Y motor or motors, and so on. Normally used with relative motor coordinates (see G91).
- **H3** terminate the move when the endstop switch is triggered and set the axis limit to the current position, overriding the value that was set by M208.
- **H4** terminate the move when the endstop switch is triggered and update the current position (supported in RRF 3.2 or later)

The meaning of the S parameter has changed over successive versions of RepRapFirmware. It currently sets the laser power when M452 Laser mode is set, but was also used for homing behaviour. See below.

RRF 3.5 and later

RRF 3.4 and earlier

In **RRF 3.5 and later**:

- **H** parameter controls movement type
- **S** parameter sets laser power with range of 0-255 when <a href="/User_manual/Reference/Gcodes/M452" class="is-internal-link is-valid-page">M452</a> Laser mode is set, otherwise ignored. M452 R\[0-255\] parameter sets the maximum laser power, the G1 S parameter sets a proportion of this.

<table>
<thead>
<tr>
<th colspan="2" style="text-align: left;">RRF 3, G0/G1 H parameter BEFORE and AFTER M452 Laser Mode.</th>
</tr>
</thead>
<tbody>
<tr>
<td style="text-align: left;"><strong>Parameter</strong></td>
<td><strong>Meaning</strong></td>
</tr>
<tr>
<td style="text-align: left;">G1 Xnnn Ynnn Znnn H0 (default)</td>
<td>Ignore endstops while moving but apply axis limits. Don't allow movement if the axis has not previously been homed unless M564 has been used to allow it.</td>
</tr>
<tr>
<td style="text-align: left;">G1 Xnnn Ynnn Znnn H1</td>
<td>Sense endstops while moving (ignoring the axis limits) and stop when the endstop is hit. On Delta, Scara and Polar machines, axis letters refer to individual motors.</td>
</tr>
<tr>
<td style="text-align: left;">G1 Xnnn Ynnn Znnn H2</td>
<td>Ignore endstops and axis limits while moving. Also ignore if axis has not been homed. On Delta, Scara, Polar and Core XY machines axis letters refer to individual towers (delta) or individual joint motors (scara) or A/B motors (CoreXY).</td>
</tr>
<tr>
<td style="text-align: left;">G1 Xnnn Ynnn Znnn H3</td>
<td>Sense endstops while measuring axis length, setting the appropriate M208 limit to the measured position at which the endstop switch triggers.</td>
</tr>
<tr>
<td style="text-align: left;">G1 Xnnn Ynnn Znnn H4</td>
<td>Sense endstops while moving, update the current position at which the endstop switch triggers (supported in RRF 3.2 and later).</td>
</tr>
</tbody>
</table>

<table>
<thead>
<tr>
<th colspan="2" style="text-align: left;">RRF 3.5 and later, G0/G1 S parameter BEFORE M452 Laser Mode.</th>
</tr>
</thead>
<tbody>
<tr>
<td colspan="2" style="text-align: left;">S parameter is ignored</td>
</tr>
</tbody>
</table>

<table>
<thead>
<tr>
<th colspan="2" style="text-align: left;">RRF 3, G0/G1 S parameter AFTER M452 Laser Mode.</th>
</tr>
</thead>
<tbody>
<tr>
<td colspan="2" style="text-align: left;">S parameter sets laser power with range of 0-255.</td>
</tr>
</tbody>
</table>

Note: a G1 Snnn command without axis movement will not trigger the laser; there must be some movement. For example:\
`G1 S128 ; laser does not turn on`\
`G1 X10 S128 ; laser turns on`

In **RRF 3.5.0 and later**:

- **Snnn:nnn:...** parameter is additionally used for 'Raster clustering' mode. Up to 8 S parameters are supported.

To increase the speed of raster engraving, raster clustering mode has been implemented. A single G1 move is split up into equal portions by multiple values in the S parameter, e.g. `G1 X50 S100:50:25:50:100` would move 50mm and change the laser power every 10mm. This allows more commands to fit in the command buffer, to keep speed up. Laser cutter software such as Lightburn supports raster clustering.

In **RRF 3.0 to 3.4**:

- **H** parameter controls movement type, with the same meanings as in RRF 3.5 and later.
- **S** parameter has the same meaning as H when the machine is not in <a href="/User_manual/Reference/Gcodes/M452" class="is-internal-link is-valid-page">M452</a> Laser mode. In Laser mode it sets the laser power.

In **RRF 2.02 to 2.05.1**:

- **H** parameter controls movement type.
- **S** parameter controls movement type BEFORE M452 Laser Mode is set. S parameter sets laser power with range of 0-255 AFTER <a href="/User_manual/Reference/Gcodes/M452" class="is-internal-link is-valid-page">M452</a> Laser mode is set. M452 R\[0-255\] parameter sets the maximum laser power, the G1 S parameter sets a proportion of this.

<table>
<thead>
<tr>
<th colspan="2" style="text-align: left;">RRF 2.02 to 2.05.1, G0/G1 H parameter BEFORE and AFTER M452 Laser Mode.</th>
</tr>
</thead>
<tbody>
<tr>
<td style="text-align: left;"><strong>Parameter</strong></td>
<td><strong>Meaning</strong></td>
</tr>
<tr>
<td style="text-align: left;">G1 Xnnn Ynnn Znnn H0</td>
<td>Ignore endstops while moving.</td>
</tr>
<tr>
<td style="text-align: left;">G1 Xnnn Ynnn Znnn H1</td>
<td>Sense endstops while moving (ignoring the axis limits). On Delta (only), axis letters refer to individual towers.</td>
</tr>
<tr>
<td style="text-align: left;">G1 Xnnn Ynnn Znnn H2</td>
<td>Ignore endstops while moving. Also ignore if axis has not been homed. On Delta and Core XY, axis letters refer to individual towers.</td>
</tr>
<tr>
<td style="text-align: left;">G1 Xnnn Ynnn Znnn H3</td>
<td>Sense endstops while measuring axis length, setting the appropriate M208 limit to the measured position at which the endstop switch triggers.</td>
</tr>
</tbody>
</table>

<table>
<thead>
<tr>
<th colspan="2" style="text-align: left;">RRF 2.02 to 2.05.1, G0/G1 S parameter BEFORE M452 Laser Mode.</th>
</tr>
</thead>
<tbody>
<tr>
<td style="text-align: left;"><strong>Parameter</strong></td>
<td><strong>Meaning</strong></td>
</tr>
<tr>
<td style="text-align: left;">G1 Xnnn Ynnn Znnn S0</td>
<td>Ignore endstops while moving.</td>
</tr>
<tr>
<td style="text-align: left;">G1 Xnnn Ynnn Znnn S1</td>
<td>Sense endstops while moving. On Delta (only), axis letters refer to individual towers.</td>
</tr>
<tr>
<td style="text-align: left;">G1 Xnnn Ynnn Znnn S2</td>
<td>Ignore endstops while moving. Also ignore if axis has not been homed. On Delta and CoreXY, axis letters refer to individual towers.</td>
</tr>
<tr>
<td style="text-align: left;">G1 Xnnn Ynnn Znnn S3</td>
<td>Sense endstops while measuring axis length, and set the appropriate M208 limit to the measured position at which the endstop switch triggers.</td>
</tr>
</tbody>
</table>

<table>
<thead>
<tr>
<th colspan="2" style="text-align: left;">RRF 2.02 to 2.05.1, G0/G1 S parameter AFTER M452 Laser Mode.</th>
</tr>
</thead>
<tbody>
<tr>
<td colspan="2" style="text-align: left;">S parameter sets laser power with range of 0 to 255.</td>
</tr>
</tbody>
</table>

In **RRF 2.01 and earlier**:

- **S** parameter controls the movement type. There is no H parameter or M452 Laser Mode.

<table>
<thead>
<tr>
<th colspan="2" style="text-align: left;">RRF_2.01 and earlier, G0/G1 S parameter</th>
</tr>
</thead>
<tbody>
<tr>
<td style="text-align: left;"><strong>Parameter</strong></td>
<td><strong>Meaning</strong></td>
</tr>
<tr>
<td style="text-align: left;">G1 Xnnn Ynnn Znnn S0</td>
<td>Ignore endstops while moving.</td>
</tr>
<tr>
<td style="text-align: left;">G1 Xnnn Ynnn Znnn S1</td>
<td>Sense endstops while moving. On Delta (only), axis letters refer to individual towers.</td>
</tr>
<tr>
<td style="text-align: left;">G1 Xnnn Ynnn Znnn S2</td>
<td>Ignore endstops while moving. Also ignore if axis has not been homed. On Delta and CoreXY, axis letters refer to individual motors.</td>
</tr>
<tr>
<td style="text-align: left;">G1 Xnnn Ynnn Znnn S3</td>
<td>Sense endstops while measuring axis length, and set the appropriate M208 limit to the measured position at which the endstop switch triggers.</td>
</tr>
</tbody>
</table>

#### Feedrate

\

``` cblock
G1 F1500
G1 X50 Y25.3 E22.4
```

In the above example, we set the feedrate to 1500mm/minute on line 1, then move to 50mm on the X axis and 25.3mm on the Y axis while extruding 22.4mm of filament between the two points.\
\

``` cblock
G1 F1500
G1 X50 Y25.3 E22.4 F3000
```

However, in the above example, we set a feedrate of 1500mm/minute on line 1, then do the move described above accelerating to a feedrate of 3000 mm/minute as it does so. The extrusion will accelerate along with the X and Y movement, so everything stays synchronised.

Feedrate is treated as simply another variable (like X, Y, Z, and E) to be linearly interpolated. This gives complete control over the acceleration and deceleration of the printer head in such a way that ensures that everything moves smoothly together, and the right volume of material is extruded at all points. The feedrate specified may not be reached due to a lower feedrate limit being configured, or the move being too short for the axis to accelerate and decelerate in time.

**For CNC users especially: RRF has a default minimum movement speed of 0.5mm/sec.** In firmware 2.03 and later this can be changed using the I ('i') parameter of the M203 command.

#### Maximum Length of Moves

##### Microstep counter limit

The firmware keeps track of the exact number of microsteps sent to each movement axis using a 32-bit signed integer microstep counter, this limits the maximum absolute move and axis length to (2^31 - 1) microsteps. This does not apply to extruder drives. The firmware multiplies the requested axis position (after adding any offsets) by the steps/mm to get the required microstep position and the microstep counter accumulates across multiple moves, as the axis position increases it increments, as it decreases it decrements. The maximum size of the microstep counter is only an issue for situations where an axis needs to accommodate one or more moves or an overall axis length that would overflow the counter (i.e. an extremely long axis, or an extremely high resolution axis). In typical uses this is not a concern, for example on a standard linear axis using 160 microsteps/mm an axis of over 13km is supported. In cases where the microstep counter is not sufficient (e.g. a very high resolution rotary axis moving for a very long time) G92 can be used to set the origin to a new point on the axis and thus reset the counter.

In a similar manner, if the requested axis position gets very large then accuracy will suffer, because it is held and calculated as a 32-bit float.

##### Move time limit

The maximum duration of a single move that RRF can handle is about 47 minutes on Duet 3 (which is 2^31 cycles of the 750kHz clock) and 38 minutes on Duet 2. If very long running moves are required (e.g. a long running rotary axis) then split the move into several commands each taking no more than about 30 minutes.

## G2: Controlled Arc Move

Clockwise arc move. Supported by RRF 1.18 and later in FDM mode, RRF 1.20 and later in CNC mode, and RRF 2.01 and later in Laser mode.\
See 'G3: Controlled Arc Move' for usage.

## G3: Controlled Arc Move

Counterclockwise arc move. Supported by RRF 1.18 and later in FDM mode, RRF 1.20 and later in CNC mode, and RRF 2.01 and later in Laser mode.

### Usage

- G2 Xnnn Ynnn Znnn Innn Jnnn Ennn Fnnn *(Clockwise Arc)*
- G3 Xnnn Ynnn Znnn Innn Jnnn Ennn Fnnn *(Counterclockwise Arc)*

### Parameters

- **Xnnn** The position to move to on the X axis.
- **Ynnn** The position to move to on the Y axis.
- **Znnn** The position to move to on the Z axis.
- **Innn** The X coordinate of the arc centre **relative to the current X coordinate** (optional, ignored if R parameter is present).
- **Jnnn** The Y coordinate of the arc centre **relative to the current Y coordinate** (optional, ignored if R parameter is present).
- **Knnn** The Z coordinate of the arc centre **relative to the current Z coordinate** (optional, ignored if R parameter is present). (RRF v3.3 and later)
- **Ennn** The amount to extrude between the starting point and ending point.<sup>1</sup>
- **Fnnn** The feedrate per minute of the move between the starting point and ending point (optional, defaults to the current feedrate).
- **Rnnn** The radius of the arc (optional, RRF2.03 and later)
- **Snnn** (M452 Laser mode only) Laser power 0-255. See G1 S parameter for usage. Raster clustering not supported. (RRF 2.01 and later)

Either the R parameter must be provided, or at least one of I and J must be provided. To draw a complete circle, define the position of the centre using I and/or J and make X and Y the same as the current X and Y coordinates.

<sup>1</sup>Where a tool has more than one extruder drive then Ennn:nnn:nnn etc. is supported to allow for the individual movement of each to be controlled directly. This overrides the extruder mix ratio set with M567

### Examples

\

``` cblock
G2 X90.6 Y13.8 I5 J10 E22.4 ; (Move in a Clockwise arc from the current point to point (X=90.6,Y=13.8), with a centre point at (X=current_X+5, Y=current_Y+10), extruding 22.4mm of material between starting and stopping)
G3 X90.6 Y13.8 I5 J10 E22.4 ; (Move in a Counterclockwise arc from the current point to point (X=90.6,Y=13.8), with a centre point at (X=current_X+5, Y=current_Y+10), extruding 22.4mm of material between starting and stopping)
G2 X100 Y50 R200            ; (draw a clockwise arc with radius 200 from the current position to X=100 Y=50)
```

### Notes

- In RRF 3.6.2 and later, when the arc centre is given by I, J or K parameters, RRF reports the error "final radius not equal to initial radius" and does not execute the move if the distances from the start point and from the end point to the arc centre differ by more than 0.0022mm (0.00022 inch) in CNC mode, or by more than 0.05mm in FDM and Laser mode. The error aborts the job file or macro that contains the command, and any job file or macro that called it. For example, if the generated GCode is:\
  \

  ``` cblock
  G1 X50 Y0
  G2 X60 Y0 J10
  ```

  \
  The J parameter sets the arc centre to Y10 (J is relative to the current Y position). The start point is 10mm from the arc centre and the end point X60 Y0 is 14.14mm from it, so RRF reports the error. To draw the arc to X60 Y10 (a 3/4 circle going clockwise with G2), the command should be \`G2 X60 Y10 J10\`.

- **RRF 3.3 and later:** Use of I, J and K parameters depends on the plane selected with G17, G18 or G19. Use I and J for the XY plane (G17), I and K for XZ plane (G18), and J and K for YZ plane (G19).

- RRF maintains a flag for feedrate (F parameter). For all G1/2/3 moves (and G0 moves in FDM mode) the following is true:
  - Each input channel (SD card, USB, http, telnet etc.) has its own flag for feedrate.
  - At the end of running config.g at startup, the flag state is copied to all input channels. If no feedrate is specified in config.g, the default of 3000mm/min (50mm/s) is used.
  - The feedrate stored by the flag is used if the next G0/1/2/3 command doesn't include an F parameter.
  - The flag state is saved when a macro starts and is restored when a macro ends.

## G4: Dwell

Pause the machine for a period of time.

### Parameters

- **Pnnn** Time to wait, in milliseconds
- **Snnn** Time to wait, in seconds

### Examples

\

``` cblock
G4 P200 ; wait for 200 milliseconds
```

In this case, sit still doing nothing for 200 milliseconds. The state of the machine, for example the bed and extruder temperatures, will still be preserved and controlled during the delay.

## G10: Tool Temperature Setting

Note that this use of G10 may be deprecated in a future version of RRF, although it will remain available for a substantial time. It will be replaced with <a href="/User_manual/Reference/Gcodes/M568" class="is-internal-link is-valid-page" target="_blank">M568</a> which can already be used for temperature setting in firmware 3.3 and later.

This form of the G10 command is recognised by having a P combined with at least an R or S parameter.

### Usage

- G10 Pnnn Rnnn Snnn

### Parameters

- **Pnnn** Tool number
- **Rnnn** Standby temperature(s)
- **Snnn** Active temperature(s)

### Order dependency

The tool must be created with M563 before it is referenced with this command.

### Examples

\

``` cblock
G10 P1 R140 S205 ; set standby and active temperatures for tool 1
```

Remember that any parameter that you don't specify will automatically be set to the last value for that parameter.

The R value is the standby temperature in <sup>o</sup>C that will be used for the tool, and the S value is its operating temperature. If you don't want the tool to be at a different temperature when not in use, set both values the same.

Temperatures set with G10 do not wait for the heaters to reach temp before proceeding. In order to wait for the temp use an M116 command after the G10 to wait for temps to be reached.

See the <a href="/User_manual/Reference/Gcodes/T" class="is-internal-link is-valid-page" target="_blank">T code (select tool)</a> below. In tools with multiple heaters the temperatures for them all are specified thus: R100.0:90.0:20.0 S185.0:200.0:150.0 .

## G10: Set workplace coordinate offset or tool offset

This form of the G10 command is recognised by having either or both of the L and P parameters. Supported on the Duet 2 series and later Duets.

### Parameters

- **Ln** (Default L1) Mode (see below)
- **Pnn** Tool number (default: current tool) if L=1, coordinate system number (default: current coordinate system) if L=2 or L=20
- **Xnnn** X offset
- **Ynnn** Y offset
- **U,V,W,A,B,C,D,...nnn** other axis offsets<sup>1</sup>
- **Znnn** Z offset<sup>2</sup>

**Modes**

- L1: this sets the tool offset, as if the L parameter was not present
- L2: this sets the origin of the coordinate system number specified by the P parameter (1 to 9) to the specified X, Y, Z... values
- L20: this is similar to L2 except that the origin is specified relative to the current position of the tool.

### Notes

<sup>1</sup>Tool offsets are applied after any X axis mapping has been performed. Therefore if for example you map X to U in your M563 command to create the tool, you should specify a U offset not an X offset. If you map X to both X and U, you can specify both offsets.

<sup>2</sup>It's usually a bad idea to put a non-zero Z value in as well unless the tools are loaded and unloaded by some sort of tool changer or are on independent carriages. When all the tools are in the machine at once they should all be positioned at the same Z height to avoid a lower tool colliding with the object while a higher tool is printing.

- Tool offsets are given as the offset of the nozzle relative to the print head reference point, so the signs are opposite to what you might expect because tool offsets are subtracted from the required printing locations during printing.
- Any parameter that you don't specify will automatically be set to the last value for that parameter. That usually means that you want explicitly to set Z0.0. RepRapFirmware will report the tool parameters if only the tool number is specified.
- The G10 workplace offsets of all workplaces are saved automatically to config-override.g using `M500`.
- Any G10 tool offsets that were established by probing are saved automatically to config-override.g using `M500`. `M500 P10` saves the offsets of all tools.

See also <a href="/User_manual/Reference/Gcodes/M585" class="is-internal-link is-valid-page" target="_blank">M585</a>.

**Tool Offset Examples**\
\

``` cblock
G10 P2 X17.8 Y-19.3 Z0.0    ; sets the offset for tool 2 to the X, Y, and Z values specified
G10 L1 P2 X17.8 Y-19.3 Z0.0 ; sets the offset for tool 2 to the X, Y, and Z values specified
```

**Coordinate Offset Example**

Suppose the current machine coordinates are `X110 Y110 Z20` and you want to make this the origin (i.e. `X0 Y0 Z0`) of the second coordinate system (accessible via G55) then there are two options:

1.  `G10 L2 P2 X110 Y110 Z20`
2.  `G10 L20 P2 X0 Y0 Z0`

The first example will set offsets to be subtracted from the current machine coordinates.

The second example will set the coordinates of the current position in the specified coordinate system directly.

### Order dependency

If this command refers to any axes other than X, Y and Z then it must appear later in config.g than the M584 command that creates those additional axes.

## G10: Retract

This form of the G10 command is recognised by having no parameters.

### Parameters

- (no parameters in the RepRapFirmware implementation)

### Examples

\

``` cblock
G10
```

### Notes

- Retracts filament then performs any zlift/hop according to settings of M207.
- RepRapFirmware recognises G10 as a command to set tool offsets and/or temperatures if the P parameter is present, and as a retraction command if it is absent.
- G10 will retract all extruders associated with a tool as defined by M563, regardless of the mixing ratio set in M567

## G11: Unretract

### Parameters

- (no parameters in the RepRapFirmware implementation)

### Examples

\

``` cblock
G11
```

### Notes

- Unretracts/recovers filament after undoing any zlift/hop according to settings of M207.
- G11 will unretract all extruders associated with a tool as defined by M563, regardless of the mixing ratio set in M567

## G17: Select XY plane for arc moves

Supported from RepRapFirmware 3.3.

**Parameters:** none

### Description

The active plane determines how the tool path of an arc (G2 or G3) is interpreted.

### Notes

- RRF maintains a flag for the selected plane for arc moves (G2 or G3). As such, the following is true:
  - Each input channel (SD card, USB, http, telnet etc.) has its own flag for the selected plane.
  - At the end of running config.g at startup, the flag state is copied to all input channels. If no plane is specified in config.g, the default G17 (XY plane) is used.
  - The flag state is saved when a macro starts and is restored when a macro ends.
- G17 is supported in RRF 2.03 to RRF 3.2.2, however as no other plane selection command (G18, G19) is supported, it accepts this command, but takes no action on receiving it.

## G18: Select XZ plane for arc moves

Supported from RepRapFirmware 3.3.\
See 'G17: Select XY plane for arc moves' for usage.

## G19: Select YZ plane for arc moves

Supported from RepRapFirmware 3.3.\
See 'G17: Select XY plane for arc moves' for usage.

## G20: Set Units to Inches

### Examples

\

``` cblock
G20 ; set units to inches
```

### Description

Units from this command onwards are in inches. Note that this is only intended to affect G0, G1 and other commands commonly found in GCode files that represent objects to print. Specifically G20 only affects: G0 to G3, G10 L2 and L20, the target coordinates of G38.2 to G38.5, G92, M206, M585 and M675. So you should use metric values in config.g when configuring the printer and then change to inches with G20 at the end of it if the GCodes you want to send to move the machine are expressed in inches by default.

### Notes

- From RRF 2.03 and later, RRF maintains a flag for the set units (mm or inches, G20 or G21). As such, the following is true:
  - Each input channel (SD card, USB, http, telnet etc.) has its own flag for the units setting.
  - At the end of running config.g at startup, the flag state is copied to all input channels. If no units are specified in config.g, the default G21 (mm) is used.
  - The flag state is saved when a macro starts and is restored when a macro ends.

## G21: Set Units to Millimetres

### Examples

\

``` cblock
G21 ; set units to millimetres
```

### Description

Units from this command onwards are in millimetres. This is the default.

### Notes

- From RRF 2.03 and later, RRF maintains a flag for the set units (mm or inches, G20 or G21). As such, the following is true:
  - Each input channel (SD card, USB, http, telnet etc.) has its own flag for the units setting.
  - At the end of running config.g at startup, the flag state is copied to all input channels. If no units are specified in config.g, the default G21 (mm) is used.
  - The flag state is saved when a macro starts and is restored when a macro ends.

## G28: Home

### Parameters

*This command can be used without any additional parameters.*

- **X** Flag to home the X axis
- **Y** Flag to home the Y axis
- **Z** Flag to home the Z axis
- **U, V, W, A, B, C, D** Flags to home additional axes that may have been created

**Restrictions**

This command may not be used within a homing file.

### Examples

\

``` cblock
G28    ; Home all axes
G28 XZ ; Home the X and Z axes
```

The **X** and **Z** parameters in this example act only as flags. Any coordinates given are ignored. For example, G28 Z10 results in the same behaviour as G28 Z. Delta printers cannot home individual axes, but must always home all three towers, so the **X Y Z** parameters are simply ignored if the firmware is in Delta mode.

The purpose of homing is to move the specified axes in such a way as to establish a known position for them, for example by moving an axis motor until an endstop switch is triggered. Homing an axis normally leaves it in a fixed position; however, this position need not be the zero position.

The way in which each axis is homed is completely configurable using the homing macro files, which specify what actions are taken. Execution of the G28 command is as follows:

- If there are no G28 parameters that correspond to axes that exist, or if the printer is a delta, then all axes are to be homed. Otherwise, the axes to be homed are determined by enumerating parameters of the G28 command.
- Each axis or delta tower to be homed is flagged as "position not known".
- If **ALL** axes or towers are to be homed, the file **homeall.g** is processed, except that on a delta printer **homedelta.g** is processed. If this process results in at least one axis, but not all axes, becoming flagged as "position known", an attempt will be made to home the remaining axes as if the G28 command had listed those axes.
- For each remaining axis flagged as "to be homed" the appropriate homing file is executed (**homex.g**, **homey.g**, **homez.g** etc.).
- If flags are used, the axes are homed in the order X, Y, Z etc., not in the order the flags are specified (e.g. G28 ZX will home X first, then Z)

For Cartesian printers that use a Z probe to home Z instead of an endstop it is sensible to set up the **homeall.g** with the XY axes to home first, then move the carriage to a safe position –usually the middle of the bed– where it can safely probe downward to home Z. For an example see <a href="/User_manual/Machine_configuration/Configuration_cartesian" class="is-internal-link is-valid-page" target="_blank">Configuring RepRapFirmware for a Cartesian printer</a>.

Neither homeall.g nor any other homing file may itself contain a G28 command; however, it may use an M98 command to invoke another homing file.

Because the behaviour of **G28** can be complex, it is recommended to consider the printer actions carefully before including **G28** in your ending GCode. On a Cartesian or CoreXY it could result in colliding with the printed object. An alternative to move the carriage at the completion of a print is to use **G0** or **G1**.

## G29: Mesh bed probe

This command uses a probe to measure the bed height at 4 or more points to determine its tilt and overall flatness. It then enables mesh bed compensation so that the nozzle will remain parallel to the bed. The printer must be homed with <a href="/User_manual/Reference/Gcodes/G28" class="is-internal-link is-valid-page" target="_blank">G28</a> before using this command.

### Usage

- G29
- G29 S0
- G29 S1 \[P"filename"\]
- G29 S2
- G29 S3 P"filename"
- G29 S4 P"filename" *(only supported in Duet 3 builds of RRF 3.5 and later)*

### Parameters

- **S0** Probe the bed, save the height map in a file on the SD card, and activate mesh bed compensation. The height map is stored in file */sys/heightmap.csv*.
- **S1** Load the height map from file and activate mesh bed compensation. The default filename is as for S0 but a different filename can be specified using the P parameter.
- **S2** Disable mesh bed compensation and clear the height map (also clears the map of invalid probe points in builds that support it)
- **S3** Save height map to the specified file (supported in RRF 2.04 and later)
- **S4** (supported in Duet 3 builds of RRF 3.5 and later) Load the grid definition and map of valid probe points from the specified file, default */sys/probePoints.csv*
- **P"file.csv"** Optional file name for height map file or probe points file to save with **S3** or load with **S1** or **S4**.
- **Kn** (supported in RRF 3.01 and later only, default 0) Z probe number

##### Mesh.g

- In RRF 3.2 and later, if G29 is commanded with no S parameter, then file **sys/mesh.g** is run if it exists.
- In RRF 3.3 and later any parameters present are passed to mesh.g.
- If sys/mesh.g is not present then the command behaves like G29 S0.

### Examples

\

``` cblock
G29 S0                    ; Probe the bed, save height map to "heightmap.csv" and enable mesh bed compensation
G29 S3 P"usual.csv"       ; Save the current height map to file "usual.csv"
G29 S2                    ; Disable mesh bed compensation
G29 S1 P"usual.csv"       ; Load height map file "usual.csv" and enable mesh bed compensation
G29 S4 P"probePoints.csv" ; Load probe points file "probePoints.csv"
```

### Notes

- To define the probe grid, see <a href="/User_manual/Reference/Gcodes/M557" class="is-internal-link is-valid-page" target="_blank">M557</a>.
- You can define a height to taper off the compensation using <a href="/User_manual/Reference/Gcodes/M376" class="is-internal-link is-valid-page" target="_blank">M376</a>
- You can find more detailed information about setting up <a href="/User_manual/Connecting_hardware/Z_probe_mesh_bed" class="is-internal-link is-valid-page" target="_blank">Mesh Bed Compensation here</a>.
- To see the format of a height map file, generate one and then download it in DWC
- The S4 subfunction supports selective probing, such as probing a grid with holes in it. The probe points file (default */sys/probePoints.csv*) needs to be manually created. To use:
  1.  Create a valid probe points file; the default file name is */sys/probePoints.csv*. The format of a probe points file is similar to a height map file except for the following:

  - The first line must start with "RepRapFirmware probe points file v2" instead of "RepRapFirmware height map file v2" (the rest of the line is not processed)
  - The fourth and subsequent lines have the value 1 at points that are to be probed if they are reachable and 0 at points that are to be omitted.

  2.  Send an appropriate G29 S4 command, e.g. `G29 S4 P"probePoints.csv"`.
  3.  When G29 S0 is called subsequently, the grid definition defined in the probe points file is used instead of the grid defined by M557, and reachable points are probed or not as indicated in the file.
- If you have a probe that needs to be deployed and retracted (e.g. a BLTouch) see the <a href="/User_manual/Connecting_hardware/Z_probe_connecting#controlling-deployable-probes" class="is-internal-link is-valid-page">Controlling deployable probes</a> documentation. **NOTE** If you have **deployprobe.g** or **retractprobe.g** in the /sys/ directory the firmware will attempt to use them; only have them if you need them.

## G30: Single Z-Probe

### Usage

- G30 \[Pnnn\] \[Xnnn\] \[Ynnn\] \[Znnn\] \[Hnnn\] \[Snnn\]

### Parameters

- **Pnnn** Probe point number
- **Xnnn** X coordinate
- **Ynnn** Y coordinate
- **Znnn** Z coordinate
- **Hnnn** Height correction
- **Snnn** Set parameter
- **Kn** (supported in RRF 3.01 and later, default 0) Z probe number

### Examples

\

``` cblock
G30     ; Probe the bed at the current XY position. When the probe is triggered, set the Z coordinate to the probe trigger height.
G30 S-1 ; Probe the bed at the current XY position. When the probe is triggered, do not adjust the Z coordinate, just report the machine height at which the probe was triggered.
G30 S-2 ; Probe the bed at the current XY position. When the probe is triggered, adjust the Z offset of the current tool to make the current position Z=0.
G30 S-3 ; Probe the bed and set the Z probe trigger height to the height it stopped at (supported in RRF 2.03 and later)

G30 P0 X20 Y50 Z-99999       ; Probe the bed at X20 Y50 and save the XY coordinates and the height error as point 0
G30 P3 X180 Y180 Z-99999 S4  ; Probe the bed at X180 Y180, save the XY coordinates and the height error as point 3 and calculate 4-point compensation or calibration
G30 P3 X180 Y180 Z-99999 S-1 ; As previous example but just report the height errors
```

### Description

**Caution:** the XY coordinates are permitted to be outside the normal printable bed area! This is intentional, because some printers (e.g. delta printers) benefit from probing areas not used for printing.

**G30 without a P parameter**

This probes the bed starting at the current height. Depending on the value of the S parameter (0, -1, -2 or -3) it can be used to home the Z axis, to measure the Z probe trigger height, to adjust the Z offset of the current tool, or to adjust the Z probe trigger height.

- G30, G30 S0 or G30 S-4 or lower are just normal probes. When the probe is triggered, sets the Z coordinate to the probe trigger height.
- G30 S-1 probes and reports the Z value when the probe triggers.
- G30 S-2 probes and adjusts the tool Z offset to make the actual stop height match the configured value. A tool must be selected first when using G30 S-2.
- G30 S-3 probes and adjusts the probe trigger height to match the actual stop height.

**G30 with a P parameter**

This is used for operations that are performed after the printer has been homed and that require the height error at more than one probe point to be measured. These operations are typically performed in the bed.g file, with a G30 line for each probe point. With a Z parameter of -9999 or lower, the head moves to the specified XY coordinates and the dive height (set using the H parameter in the M558 command), and probes the bed.

For example, a bed.g for a Cartesian/CoreXY machine probing 3 points might be:\
\

``` cblock
G28 ; home
G30 P0 X20 Y190 Z-99999 ; probe point 0 near a leadscrew
G30 P1 X180 Y190 Z-99999 ; probe point 1 near a leadscrew
G30 P2 X100 Y10 Z-99999 S3 ; probe point 2 near a leadscrew and calibrate 3 motors
```

The **P parameter** is the probe point number for each G30 command. It should start at P0 and increase sequentially for each additional probe point.

The **S parameter** on the last G30 command in the sequence indicates that a complete set of points has been probed and instructs the firmware what sort of calibration to perform.

- Cartesian/CoreXY kinematics: S-1 will report the Z offset for each probed point, but no calibration is done. S0 specifies that the number of factors to be calibrated is the same as the number of points probed. Otherwise, the value indicates the number of factors to be calibrated, which must be no greater than the number of points probed, e.g. S3 in the above example with 3 points probed. See also: <a href="/User_manual/Connecting_hardware/Z_probe_auto_levelling" class="is-internal-link is-valid-page" target="_blank">Bed levelling using multiple independent Z motors</a>
- Linear delta kinematics: S-1 will report the Z offset for each probed point, but no calibration is done. S parameter values of 3, 4, 6, 7, 8 or 9 are for auto calibration. See <a href="/User_manual/Tuning/Delta_calibration#setting-up-the-bedg-file" class="is-internal-link is-valid-page" target="_blank">Calibrating a Delta Printer, setting up the bed.g file</a> for a more detailed explanation.
- Rotary delta kinematics: S-1 will report the Z offset for each probed point, but no calibration is done. S parameter values of 3, 4, 5, or 7 are for auto calibration (experimental).

NOTE:

- If a "normal" **Z parameter** is given instead of -9999 or lower, then the bed is not probed, but instead that value is used as if the Z probe had triggered at that height.
- The **H parameter** is an optional height correction for that probe point. It allows for the Z probe having a trigger height that varies with XY position. The nominal trigger height of the Z probe (e.g. at bed centre) is declared in the Z parameter of the G31 command in the config.g file. When you probe using G30 and the probe triggers, the firmware will assume that the nozzle is at the nominal trigger height plus the value you have in the H parameter. For example, when doing delta calibration, it can account for the change in trigger height caused by effector tilt, if the vertical offset caused by the tilt has been measured.
- The **K parameter** is applicable to all G30 commands. It is the Z probe number, default 0. It is not remembered between G30 commands; it always defaults to 0.
- Using a Scanning Z Probe as a normal Z probe is supported in RRF 3.5.0 and later.
- If you have a probe that needs to be deployed and retracted (e.g. a BLTouch) see the <a href="/User_manual/Connecting_hardware/Z_probe_connecting#controlling-deployable-probes" class="is-internal-link is-valid-page">Controlling deployable probes</a> documentation. **NOTE** If you have **deployprobe.g** or **retractprobe.g** in the /sys/ directory the firmware will attempt to use them; only have them if you need them.

## G31: Set or Report Current Probe status

### Usage

- G31 Knn Pnnn Znnn \[Xnnn Ynnn ...\] \[Snnn Hnnn Tnnn:nnn\] ; RRF v3.3 and later
- G31 Kn Pnnn Znnn \[Xnnn Ynnn ...\] \[Snnn Hnnn Tnnn\] ; RRF v3.0 to v3.2
- G31 Pnnn Znnn \[Xnnn Ynnn ...\] \[Snnn Tnnn\] ; RRF v2.x and earlier

### Parameters

RepRapFirmware v3.3 and later

RepRapFirmware v3.0 to v3.2

RepRapFirmware v2.x and earlier

- **Kn** Selects the Z probe number. If there is no K parameter then Z probe 0 is used.
- **Pnnn** Trigger value. For load cell probes (type 12) this is the trigger force in grams, relative to the automatic tare taken at the start of each probing move; it may be negative to trigger when the force falls to the threshold, for example when probing towards a surface above the nozzle (RRF 3.7 and later).
- **Znnn** Trigger Z height in mm (default 0.7)
- **X,Y,U,V,W,A,B,C...nnn** Probe Offsets for all axes except Z<sup>1</sup>
- **Snnn** Calibration temperature<sup>2</sup>
- **Tnnn or Tnnn:nnn** Temperature coefficient<sup>3</sup>
- **Hnnn** Selects the sensor number (defined by M308) to use for temperature compensation when the S and T parameters are used.<sup>2</sup>

##### Notes

<sup>1</sup> X,Y,U,V,W,A,B,C...nnn offsets of the Z probe relative to the print head reference point can be specified. This allows you to calculate your probe coordinates based on the geometry of the bed, without having to correct them for Z probe X,Y,U,V,W,A,B,C...nnn offset.

<sup>2</sup> Optional parameter 'S' specifies the temperature in °C at which the specified Z parameter is correct. The default is current temperature. In RRF3 you must specify which temperature sensor to use in the 'H' parameter.

<sup>3</sup> Optional parameter 'T' specifies one, or two, temperature coefficients of the Z parameter, default zero. This is useful for probes that are affected by temperature.

- If one parameter is specified, it is the variation in Z parameter height with the change in sensor temperature in mm/°C. The parameter is applied to the difference between current measured temperature and calibration temperature 'S'. For example, `G31 Z1.2 T0.02 S20 H2` when sensor 2 measures 26C would calculate trigger height as 1.2 + 0.02x6 = 1.32mm
- If two parameters are specified, the first is the variation in Z parameter height with the change in sensor temperature in mm/°C, and the second is the variation in Z parameter height with the square of temperature. The parameters are applied to the difference between current measured temperature and calibration temperature 'S'. For example, `G31 Z1.2 T0.03:0.02 S20 H2` when sensor 2 measures 26C would calculate trigger height as 1.2 + 0.03x6 + 0.02x6x6 = 2.1mm

- **Kn** Selects the Z probe number. If there is no K parameter then Z probe 0 is used.
- **Pnnn** Trigger value
- **Znnn** Trigger Z height
- **Xnnn** Probe X offset<sup>1</sup>
- **Ynnn** Probe Y offset<sup>1</sup>
- **Snnn** Calibration temperature<sup>2</sup>
- **Cnnn or Cnnn:nnn** Temperature coefficient<sup>3</sup>
- **Hnnn** Selects the sensor number (defined by M308) to use for temperature compensation when the C and S parameters are used.<sup>2</sup>

##### Notes

<sup>1</sup> X and Y offsets of the Z probe relative to the print head reference point can be specified. This allows you to calculate your probe coordinates based on the geometry of the bed, without having to correct them for Z probe X and Y offset.

<sup>2</sup> Optional parameter 'S' specifies the temperature in °C at which the specified Z parameter is correct. The default is current temperature. In RRF3 you must specify which temperature sensor to use in the 'H' parameter.

<sup>3</sup> Optional parameter 'C' specifies one, or two (RRF v3.2), temperature coefficients of the Z parameter, default zero. This is useful for probes that are affected by temperature.

- If one parameter is specified, it is the variation in Z parameter height with the change in sensor temperature in mm/°C. The parameter is applied to the difference between current measured temperature and calibration temperature 'S'. For example, `G31 Z1.2 C0.02 S20 H2` when sensor 2 measures 26C would calculate trigger height as 1.2 + 0.02x6 = 1.32mm
- If two parameters are specified (RRF v3.2), the first is the variation in Z parameter height with the change in sensor temperature in mm/°C, and the second is the variation in Z parameter height with the square of temperature. The parameters are applied to the difference between current measured temperature and calibration temperature 'S'. For example, `G31 Z1.2 C0.03:0.02 S20 H2` when sensor 2 measures 26C would calculate trigger height as 1.2 + 0.03x6 + 0.02x6x6 = 2.1mm

- **Pnnn** Trigger value
- **Znnn** Trigger Z height
- **Xnnn** Probe X offset<sup>1</sup>
- **Ynnn** Probe Y offset<sup>1</sup>
- **Snnn** Calibration temperature<sup>2</sup>
- **Cnnn** Temperature coefficient<sup>3</sup>
- **Tnnn** (RRF 1.17 and later) Z probe type to which the S and C parameters apply, defaults to the current Z probe type as defined by M558 P parameter.<sup>4</sup>

##### Notes

<sup>1</sup> X and Y offsets of the Z probe relative to the print head reference point (i.e. the position when the empty tool is selected) can be specified. This allows you to calculate your probe coordinates based on the geometry of the bed, without having to correct them for Z probe X and Y offset.

<sup>2</sup> Optional parameter 'S' specifies the temperature in °C at which the specified Z parameter is correct. The default is current temperature. In RRF2 the bed temperature reading is used.

<sup>3</sup> Optional parameter 'C' specifies the temperature coefficient of the Z parameter, default zero. This is useful for probes that are affected by temperature. When the parameter is specified, it is the variation in Z parameter height with the change in sensor temperature in mm/°C. The parameter is applied to the difference between current measured temperature and calibration temperature 'S'. For example, `G31 Z1.2 C0.02 S20` when the bed measures 26C would calculate trigger height as 1.2 + 0.02x6 = 1.32mm

<sup>4</sup> Separate G31 parameters may be defined for different probe types (i.e. 0+4 for switches, 1+2 for IR probes and 3 for alternative sensors). To specify which probe you are setting parameters for, send an <a href="/User_manual/Reference/Gcodes/M558" class="is-internal-link is-valid-page" target="_blank">M558</a> command to select the probe type before sending the G31 command, or use the T parameter.

### Examples

\

``` cblock
G31 P500 Z2.6
G31 X16.0 Y1.5

; RRF 3.3 and later example of probe with thermistor and temperature compensation
M558 P8 C"io2.in" H1 F1000 T6000 A3                               ; Prusa PindaV2 Endstop
M308 S2 P"temp2" A"Pinda V2" Y"thermistor" T100000 B3950  ; Prusa PindaV2 Thermistor
G31 P500 X23 Y5 Z1.1 S21 H2 T0.02                         ; Nozzle offset - Smooth Sheet
```

### Order dependency

A G31 command to set Z probe parameters must come after the M558 command that defines the Z probe.\
It must also come after M584 if it references any axes beyond X and Y (RRF \>=3.3).

### Notes

- When used on its own this reports whether the Z probe is triggered, or gives the Z probe value in some units if the probe generates height values. If combined with a Z and P field (example: G31 P312 Z0.7) this will set the Z height to 0.7mm when the Z-probe value reaches 312 when a G28 Z0 (zero Z axis) command is sent. The machine will then move a further -0.7mm in Z to place itself at Z = 0. This allows non-contact measuring probes to approach but not touch the bed, and for the gap left to be allowed for. If the probe is a touch probe and generates a simple 0/1 off/on signal, then G31 Z0.7 will tell the RepRap machine that it is at a height of 0.7mm (as configured by Z0.7 in this example) when the probe is triggered.
- If you are using the nozzle as a probe (for example with a piezo or switch that the hot end has a travel distance to trigger) then remember the Z offset may need to be negative (i.e. the probe triggers under Z0)
- The G31 parameters of each probe can be saved to config-override.g using `M500 P31`.

## G32: Run bed.g macro

### Parameters

In RRF 3.3 and later any parameters will be passed to macro file bed.g.

### Examples

\

``` cblock
G32 ; execute macro bed.g
```

The firmware executes macro file **bed.g**. This macro normally uses G30 commands to probe the bed and then perform auto calibration of a delta printer (see <a href="/User_manual/Tuning/Delta_calibration" class="is-internal-link is-valid-page" target="_blank">Calibrating a delta printer</a>), or perform bed levelling by moving the Z leadscrews independently, or display the manual corrections needed to the bed levelling screws.

For more detail on using G32 for automatic Delta calibration see: <a href="/User_manual/Tuning/Delta_calibration" class="is-internal-link is-valid-page" target="_blank">Calibrating a delta printer</a>

For more detail on using G32 for automatic levelling of a Cartesian or CoreXY see: <a href="/User_manual/Connecting_hardware/Z_probe_auto_levelling" class="is-internal-link is-valid-page" target="_blank">Bed levelling using multiple independent Z motors</a>

For more detail on using G32 for the manual bed levelling assistant see: <a href="/User_manual/Connecting_hardware/Z_probe_manual_levelling" class="is-internal-link is-valid-page" target="_blank">Using the manual bed levelling assistant</a>

## G38.2: Straight Probe

Probe towards workpiece, stop on contact, signal error if failure. Supported in RepRapFirmware 3 and later.

### Parameters

- **X,Y,Z,U,V,W,A,B,Cnnn**: Target position (after RRF 3.1.1 these are user coordinates)
- **Pnn**: Probe number to use, default 0 (deprecated in RRF 3.3 and later)
- **Knn**: Probe number to use, default 0 (RRF 3.3 and later)
- **Fnnn**: Feedrate, i.e. probing speed, mm/min (RRF 3.6.0 and later).

### Description

G38.x Straight Probe will perform a probing move in a straight line with the currently active or selected (**Pnnn**) probe. It will either move towards an obstacle (usually a workpiece) and stop on contact or move away from an obstacle until the probe loses contact.

**Modes**

- **G38.2**: probe towards workpiece, stop on contact, signal error if failure
- **G38.3**: probe towards workpiece, stop on contact
- **G38.4**: probe away from workpiece, stop on loss of contact, signal error if failure
- **G38.5**: probe away from workpiece, stop on loss of contact

**Conditions considered an error** (for G38.2 and G38.4)

- Probe already in target state (triggered for G38.2 and not triggered for G38.4)
- No target coordinates given
- Target coordinates equal to current position

### Notes

- For probing away, the probe used does not have to be inverted. This command will take care of that.
- Feedrate used for this move is the configured feedrate of the used probe (see <a href="/User_manual/Reference/Gcodes/M558" class="is-internal-link is-valid-page" target="_blank">M558 Fnnn</a>).
- In RRF 3.6.0 and later, the **F** parameter can set the feedrate. If no F parameter is specified, probing speed defaults to the speed set by M558 for the Z probe used.
- If you have a probe that needs to be deployed and retracted (e.g. a BLTouch) see the <a href="/User_manual/Connecting_hardware/Z_probe_connecting#controlling-deployable-probes" class="is-internal-link is-valid-page">Controlling deployable probes</a> documentation. **NOTE** If you have **deployprobe.g** or **retractprobe.g** in the /sys/ directory the firmware will attempt to use them; only have them if you need them.

## G38.3: Straight Probe

Probe towards workpiece, stop on contact. Supported in RepRapFirmware 3 and later.\
See 'G38.2: Straight Probe' for usage.

## G38.4: Straight Probe

Probe away from workpiece, stop on loss of contact, signal error if failure. Supported in RepRapFirmware 3 and later.\
See 'G38.2: Straight Probe' for usage.

## G38.5: Straight Probe

Probe away from workpiece, stop on loss of contact. Supported in RepRapFirmware 3 and later.\
See 'G38.2: Straight Probe' for usage.

## G53: Use machine coordinates

Supported on the Duet 2 and later Duets only.

### Examples

\

``` cblock
G53 G1 X50 Y50 Z20 ; these moves are in machine coordinates
G1 X100 Y100 Z20 ; these moves, on the line after G53, are in the currently selected coordinate system
```

G53 causes all coordinates in movement commands on the remainder of the current line of GCode to be interpreted as machine coordinates, ignoring any coordinate offset of the workplace coordinate system currently in use, and also ignoring any tool offsets. G53 is not modal and must be programmed on each line on which it is intended to be active. On the following line without G53, the coordinate system reverts to the currently selected coordinate system.

See the <a href="http://www.nist.gov/manuscript-publication-search.cfm?pub_id=823374" class="is-external-link" target="_blank" rel="noreferrer">NIST GCode Interpreter Version 3 standard</a> for more details.

## G54: Select coordinate system

Selects coordinate system 1. Supported on the Duet 2 and later Duets only.

G54 selects coordinate system 1, G55 selects coordinate system 2 etc. up to G59 which selects coordinate system 6. G59.1 selects coordinate system 7, G59.2 selects system 8 and G59.3 selects system 9.

Initially, coordinate system 1 is in use, and all coordinate systems have zero offset from the machine coordinates. To set coordinate system offsets, use the G10 command with the L2 parameter.

See the <a href="http://www.nist.gov/manuscript-publication-search.cfm?pub_id=823374" class="is-external-link" target="_blank" rel="noreferrer">NIST GCode Interpreter Version 3 standard</a> for more details.

## G55: Select coordinate system

Selects coordinate system 2. Supported on the Duet 2 and later Duets only.\
See 'G54: Select coordinate system' for usage.

## G56: Select coordinate system

Selects coordinate system 3. Supported on the Duet 2 and later Duets only.\
See 'G54: Select coordinate system' for usage.

## G57: Select coordinate system

Selects coordinate system 4. Supported on the Duet 2 and later Duets only.\
See 'G54: Select coordinate system' for usage.

## G58: Select coordinate system

Selects coordinate system 5. Supported on the Duet 2 and later Duets only.\
See 'G54: Select coordinate system' for usage.

## G59: Select coordinate system

Selects coordinate system 6. Supported on the Duet 2 and later Duets only.\
See 'G54: Select coordinate system' for usage.

## G59.1: Select coordinate system

Selects coordinate system 7. Supported on the Duet 2 and later Duets only.\
See 'G54: Select coordinate system' for usage.

## G59.2: Select coordinate system

Selects coordinate system 8. Supported on the Duet 2 and later Duets only.\
See 'G54: Select coordinate system' for usage.

## G59.3: Select coordinate system

Selects coordinate system 9. Supported on the Duet 2 and later Duets only.\
See 'G54: Select coordinate system' for usage.

## G60: Save current position to slot

Supported in firmware 1.21 and later.

### Usage

- **G60 Snn**

### Parameters

- **Snn** specifies memory slot number (0-based) to save into (default 0)

RepRapFirmware for Duets generally provides slots 0 to 5. When a print is paused the coordinates are saved to slot 1 automatically, and at the start of a tool change the coordinates are saved to slot 2 automatically. In RRF 3.7.1 and later a feed hold (M25.1) also saves the held position to slot 1, unless the job is paused. The remaining slots are free to use for any purpose. Use G0 or G1 with the appropriate R parameter to move the current tool to a saved position.

**Note:** Do not use G60 in pause.g . It is not needed as the coordinates are saved in slot 1 automatically. Using it in pause.g can lead to issues with restoring the primary and secondary motion system correctly in RRF 3.5.1

## G68: Coordinate rotation

### Usage

- G68 Xnnn Ynnn Rnnnn
- G68 Annn Bnnn Rnnnn

### Parameters

- **Xnnn, Ynnn...** Centre coordinates to rotate about
- **Annn** first centre coordinate in the selected plane (e.g. equivalent to Xnnn if the selected plane is XY)
- **Bnnn** second centre coordinate in the selected plane (e.g. equivalent to Ynnn if the selected plane is XY)
- **Rnnn** angle to rotate in degrees. Positive angles rotate counterclockwise when viewing the selected plane from above.
- **I** If present, the R angle is added to the current rotation angle instead of replacing it.

### Description

Rotates the coordinate system in the current plane as selected by <a href="/User_manual/Reference/Gcodes/G17" class="is-internal-link is-valid-page" target="_blank">G17</a>, <a href="/User_manual/Reference/Gcodes/G18" class="is-internal-link is-valid-page" target="_blank">G18</a> or <a href="/User_manual/Reference/Gcodes/G19" class="is-internal-link is-valid-page" target="_blank">G19</a>. You may either specify the coordinates of the two axes of the selected plane (e.g. X and Y if using the default XY plane or after G17) or you may specify A and B coordinates.

### Notes

- RepRapFirmware implements G68 for the XY plane only. Coordinate rotation is not applied if any of the following is true:
  - The move is a G1 Hn or G0 Hn move with n != 0;
  - The selected plane is not XY;
  - G53 is in effect;
  - A system macro (i.e. one that is invoked automatically, such as homing or tool change) is being run.
- If G68 coordinate rotation is in effect and you use one of G54 to G59.3 to switch to a different workplace coordinate system, the rotation origin will move in line with the origin of the workplace coordinate system.
- In RRF 3.6.1 and later, the current G68 rotation parameters can be saved to config-override.g using `M500 P68`.
- In RRF 3.7 and later, G68 without an R parameter reports the current rotation angle and centre.

## G69: Cancel coordinate rotation

### Parameters

- No additional parameters

### Usage

- G69

### Description

This cancels any coordinate rotation that was set up by G68.

## G90: Set to Absolute Positioning

### Parameters

- No additional parameters

### Usage

- G90

### Description

All coordinates from now on are absolute, relative to the origin of the machine.

### Notes

- RepRapFirmware uses <a href="/User_manual/Reference/Gcodes/M82" class="is-internal-link is-valid-page" target="_blank">M82</a> to set the extruder to absolute mode: extrusion is NOT set to absolute using G90
- RRF maintains a flag for the absolute/relative positioning state. As such, the following is true:
  - Each input channel (SD card, USB, http, telnet etc.) has its own flag for the absolute/relative positioning state.
  - At the end of running config.g at startup, the flag state is copied to all input channels. If no absolute/relative positioning is specified in config.g, the default G90 (absolute) is used.
  - The flag state is saved when a macro starts and is restored when a macro ends. This applies only to macros, not to job files. Changes made during job files persist for the session or until they are changed again.

## G91: Set to Relative Positioning

### Parameters

- No additional parameters

### Usage

- G91

### Description

All coordinates from now on are relative to the last position.

### Notes

- RepRapFirmware uses <a href="/User_manual/Reference/Gcodes/M83" class="is-internal-link is-valid-page" target="_blank">M83</a> to set the extruder to relative mode: extrusion is NOT set to relative using G91
- RRF maintains a flag for the absolute/relative positioning state. As such, the following is true:
  - Each input channel (SD card, USB, http, telnet etc.) has its own flag for the absolute/relative positioning state.
  - At the end of running config.g at startup, the flag state is copied to all input channels. If no absolute/relative positioning is specified in config.g, the default G90 (absolute) is used.
  - The flag state is saved when a macro starts and is restored when a macro ends. This applies only to macros, not to job files. Changes made during job files persist for the session or until they are changed again.

## G92: Set User Position

### Parameters

- *This command can be used without any additional parameters.*
- **Xnnn** new X axis position
- **Ynnn** new Y axis position
- **Znnn** new Z axis position
- **Ennn** new extruder position

### Examples

\

``` cblock
G92 X10 E90
```

Allows manual specification of the axis positions by setting the current user position to the values given. The machine position is updated as necessary taking into account tool offsets and workplace coordinate offsets. The example above would set the machine's X user coordinate to 10, and the extruder coordinate to 90. No physical motion will occur. In RepRapFirmware, a G92 without coordinates does nothing.

If a new axis position is outside the reachable area (as defined by the M208 axis limits and the kinematics), RRF limits it to the reachable area. M564 S0 disables the M208 limits.

G92 with an axis parameter marks that axis as homed. On a linear delta printer, X, Y and Z are marked as homed only if all three are given.

G92 with an X or Y parameter is not permitted while G68 coordinate rotation is in effect.

## G93: Feed Rate Mode (Inverse Time Mode)

*Supported from firmware version 3.5*

### Parameters

- No additional parameters

### Examples

\

``` cblock
G93
```

### Description

G93 is Inverse Time Mode. In inverse time feedrate mode, an F word means the move should be completed in (one divided by the F number) minutes. For example, F2.0 means the move should be completed in half a minute.

### Notes

- When the inverse time feedrate mode is active, an F word must appear on every line which has a G1, G2, or G3 motion.
- An F word on a line that does not have G1, G2, or G3 is ignored.
- Being in inverse time feedrate mode does not affect G0 (rapid move) motions in CNC and Laser mode.
- RRF maintains a flag for the feedrate mode selected, which is either Inverse Time Mode or Units per Minute. As such, the following is true:
  - Each input channel (SD card, USB, http, telnet etc.) has its own flag for the feedrate mode state.
  - At the end of running config.g at startup, the flag state is copied to all input channels. If no feedrate mode is specified in config.g, the default G94 (Units per Minute) is used.
  - The flag state is saved when a macro starts and is restored when a macro ends. This applies only to macros, not to job files. Changes made during job files persist for the session or until they are changed again.

## G94: Feed Rate Mode (Units per Minute)

*Supported from firmware version 3.5*

### Parameters

- No additional parameters

### Examples

\

``` cblock
G94
```

### Description

G94 is Units per Minute Mode. In units per minute feed mode, an F word is interpreted to mean the controlled point should move at a certain number of inches per minute, millimetres per minute, or degrees per minute, depending upon what length units are being used and which axis or axes are moving.

### Notes

- RRF maintains a flag for the feedrate mode selected, which is either Inverse Time Mode or Units per Minute. As such, the following is true:
  - Each input channel (SD card, USB, http, telnet etc.) has its own flag for the feedrate mode state.
  - At the end of running config.g at startup, the flag state is copied to all input channels. If no feedrate mode is specified in config.g, the default G94 (Units per Minute) is used.
  - The flag state is saved when a macro starts and is restored when a macro ends. This applies only to macros, not to job files. Changes made during job files persist for the session or until they are changed again.

# M-commands

## M0: Stop or Unconditional stop

### Parameters

- *This command can be used without any additional parameters.*

### Examples

\

``` cblock
M0
```

M0 in RepRapFirmware 3.5 and later

M0 in RepRapFirmware 3.4 and earlier

The effect of M0 depends on the state of the machine.

1.  The firmware finishes any moves left in its buffer.
2.  From within the job file: the job ends and stop.g is run if present.\
    From any other input when the job is paused (M25), or in RRF 3.7.1 and later stopped by a feed hold (M25.1): the job is cancelled and cancel.g is run if present, or stop.g if cancel.g does not exist.\
    From any other input when the job is neither paused nor held: M0 reports "Pause the print before attempting to cancel it" and does nothing else.
3.  If neither file exists then all heaters are turned off.

**Note:** From RRF 3.5.0, when a print file completes normally then file stop.g is run automatically even if the print file did not end with an M0 command.

**Note:** Since RRF 3.5.0, cancel.g is run whether or not the axes are homed. Check for homed axes in cancel.g before moving.

**Note:** M0 does not set motors to idle current immediately. They go to idle current on the normal idle timeout set by M84, at the current set by M906 I.

The effect of M0 depends on the state of the machine.

1.  The firmware finishes any moves left in its buffer.
2.  **Either**: if the axes are homed and if a print is paused (M25), it executes the macro file **cancel.g** if present.\
    **Or**: if M0 is sent at any other time, **stop.g** is run if present.
3.  All motors are put into idle mode.
4.  If there is no stop.g or cancel.g file (as appropriate) then all heaters are turned off too. In RRF versions prior to 3.4 you can prevent heaters being turned off using parameter H1.

### 

See also <a href="/User_manual/Reference/Gcodes/M1" class="is-internal-link is-valid-page" target="_blank">M1 - sleep or conditional stop</a>, <a href="/User_manual/Reference/Gcodes/M112" class="is-internal-link is-valid-page" target="_blank">M112 - emergency stop</a>.

## M1: Sleep or Conditional stop

### Examples

\

``` cblock
M1
```

M1 in RepRapFirmware 3.5 and later

M1 in RepRapFirmware 3.4 and earlier

This command terminates the current job. At present, it behaves just like M0.

The effect of M1 depends on the state of the machine.

1.  The firmware finishes any moves left in its buffer.
2.  **sleep.g** is run if present.
3.  All motors are set to idle current. Heaters are turned off if sleep.g does not exist (RRF 3.4), or always unless H1 was given (RRF 3.3 and earlier).

If Marlin is emulated in RepRapFirmware, this does the same as <a href="/User_manual/Reference/Gcodes/M25" class="is-internal-link is-valid-page" target="_blank">M25</a> if the code was read from a serial or Telnet connection, else the macro file **sleep.g** is run before all heaters and drives are turned off.

### 

G and M codes can still be sent, the first of which will wake it up again. See also <a href="/User_manual/Reference/Gcodes/M0" class="is-internal-link is-valid-page" target="_blank">M0 - stop or unconditional stop</a>, <a href="/User_manual/Reference/Gcodes/M112" class="is-internal-link is-valid-page" target="_blank">M112 - emergency stop</a>.

## M2: Program End

### Examples

\

``` cblock
M2
```

This command terminates the current job. At present, it behaves just like M0.

Supported in v3.5.0 and later.

## M3: Spindle On, Clockwise

Supported in RepRapFirmware version 1.20 and later when the device mode is set to CNC mode (for CNC mode, see <a href="/User_manual/Reference/Gcodes/M453" class="is-internal-link is-valid-page" target="_blank">M453</a>).\
Supported in RepRapFirmware version 2.01 and later when the device mode is set to CNC and laser mode (for laser mode, see <a href="/User_manual/Reference/Gcodes/M452" class="is-internal-link is-valid-page" target="_blank">M452</a>).\
Supported in RepRapFirmware version 3.5 and later when the device mode is set to CNC, laser and FFF mode (for FFF mode, see <a href="/User_manual/Reference/Gcodes/M451" class="is-internal-link is-valid-page" target="_blank">M451</a>).

### Parameters

- **Snnn** Spindle RPM (CNC/FFF mode), laser power 0-255 (laser mode).
- **Pnnn** Spindle slot (CNC/FFF mode). Directly address a spindle slot.

### Examples

\

``` cblock
M3 S4000 ; CNC mode, turn on spindle at speed of 4000 RPM, clockwise
M3 S255  ; laser mode, set laser power to full on
```

### Notes

M3 in RepRapFirmware 3.5 and later

M3 in RepRapFirmware 3.0 to 3.4

M3 in RepRapFirmware 2.01 to 2.05.1

M3 in RepRapFirmware 1.20 to 2.0

- **M3** commands are now supported in FFF/FDM mode as well as CNC and laser mode. This will allow mixing of additive and subtractive tools without switching mode.
- **FFF mode:**
  - In FFF mode, M3 will control a predefined spindle, as 'CNC mode' below. Lasers are not supported.
- **CNC mode:**
  - M3 can be called without any parameters and will start the spindle of the current tool turning clockwise at the spindle RPM of that tool.
  - Using the S parameter will additionally set the spindle RPM of the current tool.
  - It is an error if there is no tool active or the active tool does not have a spindle assigned and there is no P parameter provided to define which spindle this should be applied to.
- **Laser mode:**
  - In 'non-sticky' mode (M452 S0), M3 commands are redundant, as all G1 commands need an S parameter to fire the laser, otherwise it just defaults to S0.
  - In 'sticky' mode (M452 S1), you can set the laser with, for example, `M3 S255`, then subsequent G1 moves will use that setting without needing an S parameter. Alternatively set the laser power with the first G1 S command, and subsequent G1 commands will use that setting, until either an `M3 S0`, `G1 S0` or `M5` is sent.
  - M3 can't be used to fire the laser on its own; the laser will only fire with a G1 movement command.
  - All M3 commands must have an S parameter. Sending M3 on its own generates an error.
  - The relationship between the S parameter and laser power depends on the R parameter that was specified in the M452 command.
  - Note there can be issues using this mode as the M-command queue is only 8 commands long, while the G-command queue is 20 commands long. You may get stuttering, particularly when raster engraving. Better to use G1 with S parameter, and the 'raster clustering' format for even better performance (see G1 entry, S parameter section).

- CNC mode:
  - M3 can be called without any parameters and will start the spindle of the current tool turning clockwise at the spindle RPM of that tool.
  - Using the S parameter will additionally set the spindle RPM of the current tool.
  - It is an error if there is no tool active or the active tool does not have a spindle assigned and there is no P parameter provided to define which spindle this should be applied to.
- Laser mode:
  - In 'non-sticky' mode (M452 S0), M3 commands are redundant, as all G1 commands need an S parameter to fire the laser, otherwise it just defaults to S0.
  - In 'sticky' mode (M452 S1), you can set the laser with, for example, `M3 S255`, then subsequent G1 moves will use that setting without needing an S parameter. Alternatively set the laser power with the first G1 S command, and subsequent G1 commands will use that setting, until either an `M3 S0` or `M5` is sent.
  - M3 can't be used to fire the laser on its own; the laser will only fire with a G1 movement command.
  - All M3 commands must have an S parameter. Sending M3 on its own generates an error.
  - The relationship between the S parameter and laser power depends on the R parameter that was specified in the M452 command.
  - Note there can be issues using this mode as the M-command queue is only 8 commands long, while the G-command queue is 20 commands long. You may get stuttering, particularly when raster engraving. Better to use G1 with S parameter.

- CNC mode:
  - M3 can be called without any parameters and will start the spindle of the current tool turning clockwise at the spindle RPM of that tool.
  - Using the S parameter will additionally set the spindle RPM of the current tool.
  - It is an error if there is no tool active or the active tool does not have a spindle assigned and there is no P parameter provided to define which spindle this should be applied to.
- Laser mode:
  - M3 turns the laser on, with the S parameter setting the laser power (0 to 255), before a series of corresponding G1 moves.
  - The relationship between the S parameter and laser power depends on the R parameter that was specified in the M452 command.
  - Note there can be issues using this mode as the M-command queue is only 8 commands long, while the G-command queue is 20 commands long. You may get stuttering, particularly when raster engraving. Better to use G1 with S parameter.

- CNC mode:
  - M3 can be called without any parameters and will start the spindle of the current tool turning clockwise at the spindle RPM of that tool.
  - Using the S parameter will additionally set the spindle RPM of the current tool.
  - It is an error if there is no tool active or the active tool does not have a spindle assigned and there is no P parameter provided to define which spindle this should be applied to.

## M4: Spindle On, Counterclockwise

Supported in RepRapFirmware version 1.20 and later when the device mode is set to CNC mode (for CNC mode, see <a href="/User_manual/Reference/Gcodes/M453" class="is-internal-link is-valid-page" target="_blank">M453</a>).\
Supported in RepRapFirmware version 3.5 and later when the device mode is set to CNC and FFF mode (for FFF mode, see <a href="/User_manual/Reference/Gcodes/M451" class="is-internal-link is-valid-page" target="_blank">M451</a>).

### Parameters

- **Snnn** Spindle RPM
- **Pnnn** Spindle slot (CNC mode only). Directly address a spindle slot.

### Examples

\

``` cblock
M4 S4000 ; turn on spindle at speed of 4000 RPM, counterclockwise
```

### Notes

M4 in RepRapFirmware 3.5 and later

M4 in RepRapFirmware 1.20 to 3.4

- **M4** commands are now supported in FFF/FDM mode as well as CNC mode. This will allow mixing of additive and subtractive tools without switching mode.
- **FFF mode:**
  - In FFF mode, M4 will control a predefined spindle, as 'CNC mode' below. Lasers are not supported.
- **CNC mode:**
  - M4 can be called without any parameters and will start the spindle of the current tool turning counterclockwise at the spindle RPM of that tool.
  - Using the S parameter will additionally set the spindle RPM of the current tool.
  - It is an error if there is no tool active or the active tool does not have a spindle assigned and there is no P parameter provided to define which spindle this should be applied to.

- CNC mode:
  - M4 can be called without any parameters and will start the spindle of the current tool turning counterclockwise at the spindle RPM of that tool.
  - Using the S parameter will additionally set the spindle RPM of the current tool.
  - It is an error if there is no tool active or the active tool does not have a spindle assigned and there is no P parameter provided to define which spindle this should be applied to.

## M5: Spindle Off

Supported in RepRapFirmware version 1.20 and later when the device mode is set to CNC mode (for CNC mode, see <a href="/User_manual/Reference/Gcodes/M453" class="is-internal-link is-valid-page" target="_blank">M453</a>).\
Supported in RepRapFirmware version 2.01 and later when the device mode is set to CNC and laser mode (for laser mode, see <a href="/User_manual/Reference/Gcodes/M452" class="is-internal-link is-valid-page" target="_blank">M452</a>).\
Supported in RepRapFirmware version 3.5 and later when the device mode is set to CNC, laser and FFF mode (for FFF mode, see <a href="/User_manual/Reference/Gcodes/M451" class="is-internal-link is-valid-page" target="_blank">M451</a>).

### Parameters

- none

### Examples

\

``` cblock
M5 ; turn off spindle/laser
```

### Notes

M5 in RepRapFirmware 3.5 and later

M5 in RepRapFirmware 3.0 to 3.4

M5 in RepRapFirmware 2.01 to 2.05.1

M5 in RepRapFirmware 1.20 to 2.0

- **M5** commands are now supported in FFF/FDM mode as well as CNC and laser mode. This will allow mixing of additive and subtractive tools without switching mode.
- **FFF mode:**
  - In FFF mode, M5 will control a predefined spindle, as 'CNC mode' below. Lasers are not supported.
- **CNC mode:**
  - M5 will stop the spindle of the current tool (if any) or all defined spindles if the current tool has no spindle assigned or there is no active tool.
- **Laser mode:**
  - In 'non-sticky' mode (M452 S0), M5 commands are redundant, as all G1 commands need an S parameter to fire the laser, otherwise it just defaults to S0.
  - In 'sticky' mode (M452 S1), `M5` (or `M3 S0` or `G1 S0`) will turn off the laser, and subsequent G1 commands (without an S parameter) will not fire the laser until another M3 S# or G1 S# command is sent.

- **CNC mode:**
  - M5 will stop the spindle of the current tool (if any) or all defined spindles if the current tool has no spindle assigned or there is no active tool.
- **Laser mode:**
  - In 'non-sticky' mode (M452 S0), M5 commands are redundant, as all G1 commands need an S parameter to fire the laser, otherwise it just defaults to S0.
  - In 'sticky' mode (M452 S1), `M5` (or `M3 S0` or `G1 S0`) will turn off the laser, and subsequent G1 commands (without an S parameter) will not fire the laser until another M3 S# or G1 S# command is sent.

- **CNC mode:**
  - M5 will stop the spindle of the current tool (if any) or all defined spindles if the current tool has no spindle assigned or there is no active tool.
- **Laser mode:**
  - M5 (or M3 S0 or G1 S0) will turn off the laser, and subsequent G1 commands (without an S parameter) will not fire the laser until another M3 S# or G1 S# command is sent.

- **CNC mode:**
  - M5 will stop the spindle of the current tool (if any) or all defined spindles if the current tool has no spindle assigned or there is no active tool.

## M17: Enable motors

Available in RepRapFirmware 3.3 and later.

### Parameters

- *This command can be used without any additional parameters.*
- **X** X axis
- **Y** Y axis
- **Z** Z axis
- **U** U axis
- **V** V axis
- **W** W axis
- ... or any other defined axis
- **E\[n\]** Extruder drive(s)
- **Snnn** Idle timeout in seconds (RRF 3.5 and later). If S is given without any axis or extruder parameters, no motors are enabled.

### Examples

\

``` cblock
M17
M17 X E0
```

Enables all axis and extruder motors when used without parameters. Motors can also be enabled selectively. For example, M17 X E0:2 will enable the X, extruder 0 and extruder 2 motors. Use this command to energise a motor for stealthChop tuning, followed by a short pause e.g. G4 P100 to allow the driver to establish the motor parameters.

## M18: Disable motors

### Parameters

- *This command can be used without any additional parameters.*
- **X** X axis
- **Y** Y axis
- **Z** Z axis
- **U** U axis
- **V** V axis
- **W** W axis
- ... or any other defined axis
- **E\[n\]** Extruder drive(s)
- **Snnn** Idle timeout in seconds. If S is given without any axis or extruder parameters, no motors are disabled.

### Examples

\

``` cblock
M18        ; Disable all axis and extruder motors
M18 X E0:2 ; Disable X, extruder 0 and extruder 2 motors.
```

### Notes

- Stops the idle hold on all or specified axes and extruders, effectively disabling the motor(s) of the specified axes, or all motors. Disables motors and allows axes to move 'freely.'
- When used without parameters, all axis and extruder motors are disabled.
- Individual motors can be disabled with the X, Y, Z etc. axis switches.
- The axes whose motors are disabled are marked as not homed.
- Be aware that by disabling idle hold during printing, you will get quality issues.

## M20: List SD card

### Parameters

- *This command can be used without any additional parameters.*
- **Snnn** Output style: 0 = text (default), 2 = JSON, 3 = Verbose JSON
- **P"path"** Folder to list, defaults to the standard folder for GCode files (0:/gcodes in RepRapFirmware)
- **Rnnn** Number of files to skip, default 0, S2 and S3 only
- **Cnnn** Maximum number of items to return, S2 and S3 only (only RRF 3.6.0 and newer)

### Examples

\

``` cblock
M20                      ; lists all files in the default folder of the internal SD card (0:/gcodes)
M20 S2 P"/gcodes/subdir" ; lists all files in the gcodes/subdir folder of the internal SD card, using JSON format
M20 P"1:/"               ; lists all files on the secondary (PanelDue) SD card's root
```

If Marlin compatibility is enabled, a file list response is encapsulated:\
\

``` cblock
Begin file list
Traffic cone.g
frog.gcode
calibration piece.g
End file list
ok
```

If RepRapFirmware emulates no firmware compatibility, a typical response looks like:\
\

``` cblock
GCode files:
"Traffic cone.g","frog.gcode","calibration piece.g"
```

RepRapFirmware always returns long filenames in the case in which they are stored.

If the S2 parameter is used then the file list is returned in JSON format as a single array called "files" with each name that corresponds to a subdirectory preceded by an asterisk, and the directory is returned in variable "dir". Example:\
\

``` cblock
M20 S2 P"/gcodes"
{"dir":"/gcodes","first":0,"files":["4-piece-1-2-3-4.gcode","Hinged_Box.gcode","Hollow_Dodecahedron_190.gcode","*Calibration pieces"],"next":0,"err":0}
```

Returned value "first" is the number of files that were skipped (as specified in the R parameter), and "next" is the number to skip next time to retrieve the next block of filenames. If "next" is zero then there are no more filenames.

The S3 parameter is similar to S2 but includes "type", "name", "size", "date", e.g.\
\

``` cblock
M20 S3 R23
{
    "dir": "0:/gcodes/",
    "first": 23,
    "files": [
        {
            "type": "f",
            "name": "Hinged_Box.gcode",
            "size": 179638,
            "date": "2022-11-09T18:56:02"
        },
        {
            "type": "f",
            "name": "frog.gcode.gcode",
            "size": 612786,
            "date": "2022-11-09T14:06:32"
        }
    ],
    "next": 0
}
```

## M21: Initialise SD card

Standalone mode

SBC mode

The specified SD card is initialised.

##### Parameters

- *This command can be used without any additional parameters.*
- **Pnnn** SD card number (default 0)

##### Examples

\

``` cblock
M21
M21 P1
```

##### Notes

- If an SD card is loaded when the machine is switched on, this will happen by default.
- SD cards must be initialised for the other SD functions to work.

In SBC mode and RRF v3.4 or newer this code may be used to mount block devices or remote endpoints using the mount command.

##### Parameters

- **Pnnn** Device node or remote endpoint
- **Snnn** Local directory to mount to (e.g. `0:/gcodes/remote`, optional if the device node is already present in /etc/fstab)
- **Tnnn** Mount type (-t flag, e.g. nfs)
- **Onnn** Mount options (-o flag)

##### Examples

\

``` cblock
M21 P"192.168.1.222:3D" S"0:/gcodes/remote" T"nfs"
M21 P"//192.168.1.222/3D" S"0:/gcodes/remote" T"cifs" O"user=myUser,password=myPass"
M21 P"curlftpfs#ftp://192.168.1.222:/3D" S"0:/gcodes/remote" T"fuse" O"user=myUser:myPass" ; requires curlftpfs package
```

##### Notes

- This requires the DuetPiManagementPlugin to be running.
- In SBC mode, this command should be in dsf-config.g NOT config.g.

## M22: Release SD card

Standalone mode

SBC mode

The specified SD card is released, so further (accidental) attempts to read from it are guaranteed to fail.

##### Parameters

- *This command can be used without any additional parameters.*
- **Pnnn** SD card number (default 0)

##### Examples

\

``` cblock
M22
M22 P1
```

##### Notes

- This command is helpful, but not mandatory before removing the card physically.

In SBC mode and v3.4 or newer this code may be used to unmount block devices or remote endpoints using the mount command.

##### Parameters

- **Pnnn** Device node or remote endpoint

##### Examples

\

``` cblock
M22 P"0:/gcodes/remote"
```

##### Notes

- This requires the DuetPiManagementPlugin to be running.
- In SBC mode, this command should be in dsf-config.g NOT config.g.

## M23: Select SD file

### Examples

\

``` cblock
M23 filename.gco
```

The file specified as filename.gco is selected ready for printing. RepRapFirmware supports long filenames as well as 8.3 format.

Full paths, including all directories and subdirectories, are limited to 120 characters.

e.g.:\
\

``` cblock
0:/gcodes/0123456789/012.gcode
```

counts as 30 characters

## M24: Start/resume SD print

### Parameters

- **P0** (Optional) Resume a paused print without running resume.g (RRF 3.3 and later)

### Examples

\

``` cblock
M24
```

The machine prints from the file selected with the M23 command. If the print was previously paused with M25, printing is resumed from that point. To restart a file from the beginning, use M23 to reset it, then M24.

When this command is used to resume a print that was paused, the macro file **resume.g** is run prior to resuming the print.

In RRF 3.7.1 and later, M24 also releases a feed hold started with <a href="/User_manual/Reference/Gcodes/M25_1" class="is-internal-link is-valid-page">M25.1</a>. If axes were jogged during the hold, the machine first returns to the held position. While a feed hold is active, M24 only releases the hold and does not run resume.g. If the job was paused before the hold, it stays paused and a second M24 resumes it. M24 is rejected while the input of a feed hold trigger (<a href="/User_manual/Reference/Gcodes/M581" class="is-internal-link is-valid-page">M581</a> K3) is still active.

> If an axis or axes are unhomed, resume.g will not run (see the equivalent behaviour in the documentation for <a href="/User_manual/Reference/Gcodes/M25" class="is-internal-link is-valid-page">M25</a>). This is to allow pausing and resuming early in a job file where a machine may not yet be homed. If axes were homed when pause.g is run and subsequently become unhomed then resuming will cancel the print without running resume.g, or if axis movement when axes are not homed is permitted via <a href="/User_manual/Reference/Gcodes/M564" class="is-internal-link is-valid-page">M564</a>, the print resumes without resume.g being run.

## M25: Pause SD print

### Examples

\

``` cblock
M25
```

The machine pauses printing at the current position within the file. To resume printing, use <a href="/User_manual/Reference/Gcodes/M24" class="is-internal-link is-valid-page" target="_blank">M24</a>. Do not use this code to pause the print in the currently printing GCode file; use <a href="/User_manual/Reference/Gcodes/M226" class="is-internal-link is-valid-page" target="_blank">M226</a> instead. M226 is intended for use in the GCode file being printed, for example to pause after a particular layer has completed. So it waits until all the moves in the queue have been completed. M25 is intended for use from a different source of GCodes than the current print from SD card (like the web interface console, PanelDue or Macro).

M25 attempts to execute as quickly as possible and follows the following logic (RRF 3.6 and earlier):

- When RRF receives M25 it will look for a move in the current queue after which it can stop without violating the configured jerk limits.
- If it finds one it stops after that move without decelerating (because the jerk limits allow that)
- If it can't find one, it completes the moves in the queue, and the rest of a segmented move that is in progress, then pauses.

In RRF 3.7 and later, RRF completes the move that is executing and the moves that have already been committed for execution. If the jerk limits allow the machine to stop after the last of these moves, or after the next move in the queue, it stops there. Otherwise RRF turns the next move in the queue, and if necessary some of the moves after it, into moves that decelerate to a stop within the configured jerk and acceleration limits. RRF discards the remaining moves in the queue and reads them again from the file when the print is resumed. When <a href="/User_manual/RepRapFirmware/Third_order_motion" class="is-internal-link is-valid-page">third-order motion control</a> is in use, all the moves in the queue are completed before the pause. To make pausing faster, use M669 to enable segmentation, for example M669 S10 (100ms segments) or M669 S20 (50ms segments).

After movement is halted as described above but prior to the pause operation completing, the macro file **pause.g** is run. This allows the head to be moved away from the print, filament to be retracted, etc.

> To stop motion without running pause.g and carry on from the exact same point, or to stop macros and other moves that are not part of a job, use <a href="/User_manual/Reference/Gcodes/M25_1" class="is-internal-link is-valid-page">M25.1</a> (RRF 3.7.1 and later).

> M25 is rejected while a feed hold is active (RRF 3.7.1 and later). Release the hold with M24 first.

> If a pause is commanded while a macro is being executed, the pause will be deferred until the macro has completed.

> If an axis or axes are unhomed, pause.g will not run, but the machine will still be paused. This is to allow pausing and resuming early in a job file where a machine may not yet be homed. Also when a print is resumed with an axis unhomed, resume.g is not run, see <a href="/User_manual/Reference/Gcodes/M24" class="is-internal-link is-valid-page">M24</a>.

## M25.1: Feed hold

Supported in RRF 3.7.1 and later.

### Parameters

- **S1** (Optional) Stop and abort: once motion has stopped, discard the queued moves, abort the current job and abort all running macros

### Examples

\

``` cblock
M25.1    ; feed hold
M24      ; carry on
M25.1 S1 ; stop and abort
```

### Description

M25.1 stops all motion as soon as possible and keeps the moves that were queued, so that <a href="/User_manual/Reference/Gcodes/M24" class="is-internal-link is-valid-page">M24</a> carries on from where the machine stopped. Unlike <a href="/User_manual/Reference/Gcodes/M25" class="is-internal-link is-valid-page">M25</a> it is not limited to jobs: it also holds moves commanded by macros and from a console. It does not run pause.g or any other macro file, and it does not change heaters, spindles or fans. While the hold is active the machine status is `held`.

RRF completes the move that is executing and the moves that have already been committed for execution, then stops within the configured jerk and acceleration limits in the same way as M25 does in RRF 3.7. To make a feed hold take effect quickly, use M669 to enable segmentation, for example M669 S20 (50ms segments). Segmentation will no longer be needed for this from RRF 3.8, which is planned to stop in the middle of a move.

A G1 H1 homing move is stopped at once and M24 completes it. Probing moves (G30, G38 and G1 H3 or H4) are completed before motion stops.

With S1 the motion stops in the same way but nothing is kept. A job in progress is aborted, which turns all heaters off without running stop.g or cancel.g, and all running macros are aborted. The motors stay energised and the axes stay homed, apart from axes whose homing move was interrupted.

### Notes

- M25.1 is not allowed in the job file. Use <a href="/User_manual/Reference/Gcodes/M226" class="is-internal-link is-valid-page">M226</a> to pause from within a job.
- M25.1 and the M24 that releases it are acted on as soon as they are received over USB, HTTP or Telnet, even while that input is waiting for another command to complete. In SBC mode DSF gives them the same priority.
- While a feed hold is active, G0 and G1 moves that do not come from the job or from a macro are executed as jogs. M24 then moves back to the held position before the held moves carry on, and the machine status is `resuming` on the way. Arcs, homing, probing and extruder moves are rejected, and jogging is not available when <a href="/User_manual/RepRapFirmware/Third_order_motion" class="is-internal-link is-valid-page">third-order motion control</a> is in use. Moves commanded by a macro wait until the hold is released.
- Jogging needs an input that is not running the held macro itself. If the macro was started from the same input, for example both from Duet Web Control, the jog is queued behind that macro and is executed after the hold has been released.
- The held position is saved to restore point 1 unless the job is paused, so `G1 R1 X0 Y0 Z0` returns to it.
- M25 is rejected while a feed hold is active. M0 cancels a held job without pausing it first.
- A feed hold can also be started by an input, see the K parameter of <a href="/User_manual/Reference/Gcodes/M581" class="is-internal-link is-valid-page">M581</a>.
- M25.1 is ignored during a simulation.

## M26: Set SD position

### Parameters

- Snnn File position from start of file in bytes
- Cn (RRF 3.7 and later, optional) The G0/G1/G2/G3 command that was in effect at the specified file position, 0 to 3 (only supported in Laser and CNC mode)
- Pnnn (Optional) Proportion of the first move to be skipped, default 0.0, must be less than 1.0
- Xnnn, Ynnn, Znnn (Optional) If the command at the specified file position is a G2 or G3 command and the P parameter is nonzero then these are the coordinates at the start of that command.

### Examples

\

``` cblock
M26 S49315
```

Set the file offset in bytes from the start of the SD card file selected by M23. The offset must correspond to the start of a GCode command. This command is used when restarting a job that was interrupted, for example by a power failure.

The C parameter restores the modal motion command for files that omit the command letter on continuation lines, as Fanuc-style and some laser GCode does (for example `X10 Y10` following an earlier `G1`). RepRapFirmware writes it into resurrect.g whenever the paused move came from a G0, G1, G2 or G3 command, and omits it when the command is not known. Without it, resuming such a file at a line that carries no command letter fails.

Pausing and resuming a file that uses implied motion commands is supported in RRF 3.7 and later, in standalone mode and in SBC mode alike.

## M27: Report SD print status

### Examples

\

``` cblock
M27
```

Reports the number of bytes processed in this format, which can be processed by Pronterface:\
\

``` cblock
SD printing byte 2134/235422
```

If no file is being printed, only this message is reported:\
\

``` cblock
Not SD printing.
```

## M28: Begin write to SD card

### Examples

\

``` cblock
M28 filename.gco
```

File specified by filename.gco is created (or overwritten if it exists) on the SD card and all subsequent commands sent to the machine on the same input are written to that file instead of being executed, until M29 is received. A file name without a path is stored in the /gcodes folder.

### Notes

The reply is `Writing to file: filename.gco`, or an error if the file cannot be opened.

RRF 3.6.5 and 3.7.1 and later: if the host closes the USB port before M29 has been sent, the upload is aborted and the partial file is deleted. In earlier versions the file stayed open and the commands of the next connection were written to it.

In SBC mode, M28 sent to USB or another serial port of the main board only works in RRF 3.6.5 and 3.7.1 and later. Earlier versions executed the lines that followed instead of writing them to the file.

To upload files that are not G-code, use <a href="/User_manual/Reference/Gcodes#m559-upload-file" class="is-internal-link is-valid-page">M559</a> or <a href="/User_manual/Reference/Gcodes#m560-upload-file" class="is-internal-link is-valid-page">M560</a>.

## M29: Stop writing to SD card

### Examples

\

``` cblock
M29
```

File opened by M28 command is closed, and all subsequent commands sent to the machine are executed as normal. In Marlin emulation the reply is `Done saving file.`

## M30: Delete a file on the SD card

### Examples

\

``` cblock
M30 filename.g
M30 "filename.g"
```

filename.g is deleted.

## M32: Select file and start SD print

### Examples

\

``` cblock
M32 filename.g
M32 "filename.g"
```

It can be used when printing from SD card and does the same as M23 and M24.

## M36: Return file information

### Examples

\

``` cblock
M36 "filename.g"
M36
```

Returns information in JSON format for the specified SD card file (if a filename was provided) or for the file currently being printed. A sample response is:\
\

``` cblock
{"err":0,"fileName":"EscherLizardModified.gcode","size":436831,"lastModified":"2017-09-21T16:58:07","height":5.20,"layerHeight":0.20,"numLayers":26,"printTime":660,"simulatedTime":1586,"filament":[1280.7],"thumbnails":[],"generatedBy":"Simplify3D(R) Version 4.0.0","customInfo":{}}
```

The "err" field is zero if successful, nonzero if the file was not found or an error occurred while processing it. The "size" field should always be present if the operation was successful. The presence or absence of other fields depends on whether the corresponding values could be found by reading the file. The "filament" field is an array of the filament lengths required from each spool. The size is in bytes, the times are in seconds, all other values are in mm. "printTime" is the printing time estimated by the slicer, "simulatedTime" is the time measured when the print was simulated by the firmware. The fields may appear in any order, and additional fields may be present. Versions of RepRapFirmware prior to 3.4 do not provide the "fileName" field if information for a specific file was requested.

The response also includes "numLayers", the number of layers (RRF 3.4 and later), and "customInfo", the values from any `;customInfo` comments in the file (RRF 3.6 and later). When no file name is given, it also includes "printDuration", the time in seconds for which the current job has been running.

RepRapFirmware 3.4 and later also return information about thumbnail images embedded in the GCode file via an additional JSON field "thumbnails". A sample value for this field is:\
\

``` cblock
"thumbnails":[{"width":32,"height":32,"format":"qoi","offset":103,"size":2140},{"width":220,"height":220,"format":"qoi","offset":2384,"size":25464}]
```

The "format" field denotes the encoding of the thumbnail and is one of "png", "qoi" or "jpeg". If there are no thumbnails embedded in the GCode file, the "thumbnails" field is an empty array.

## M36.1: Return embedded thumbnail data

This command is used to return the data for a thumbnail image in a GCode file. The offset value should be either the offset of the start of data for a thumbnail as returned by the M36 command, or the value returned in the "next" field by a previous M36.1 command. The response is in JSON format.

### Parameters

- **P"filename"** Name of the GCode file from which thumbnail data is to be retrieved
- **Snnnn** Byte offset into the file at which thumbnail data is to be fetched

### Example

\

``` cblock
M36.1 P"/gcodes/EscherLizardModified.gcode" S103
```

Sample response:\
\

``` cblock
{"thumbnail":{"fileName":"EscherLizardModified.gcode","offset":103,"data":"cW9pZgAAACA....AAAAB","next":0,"err":0}}
```

The "fileName" and "offset" values are as given in the command. "data" is part or all of the base64-encoded thumbnail data starting at that offset. "next" is zero if there is no more data for that thumbnail, otherwise not all the thumbnail data was returned and "next" is the byte offset in the file of the rest of the thumbnail data. "err" is 0 if the command was successful, otherwise "err" is nonzero and the other fields may or may not be present.

## M36.2: Return height map data

*From 3.6.1 onwards*

This command is similar to M36.1 but is used to fetch the data from a height map file. The offset value should be 0 for the first call for a given file, or the value returned in the "next" field by a previous M36.2 command for that file. The response is in JSON format.

### Parameters

- **P"filename"** Name of the text file from which height map data is to be retrieved
- **Snnnn** Byte offset into the file from which data is to be fetched

### Example

\

``` cblock
M36.2 P"/heightmap.csv" S0
```

Sample response:\
\

``` cblock
{"fragment":{"fileName":"heightmap.csv","offset":0,"data":"RepRapFirmware height map file v2 generated at 2025-02-05 15:54, min error -0.092, max error 0.034, mean -0.042, deviation 0.025\n
axis0,axis1,min0,max0,min1,max1,radius,spacing0,spacing1,num0,num1\n
X,Y,-139.90,140.00,-139.90,140.00,140.00,27.98,27.98,11,11\n
      0,      0,      0,      0,      0, -0.029,      0,      0,      0,      0,      0\n
      0,      0,  0.034,  0.023, -0.017, -0.037, -0.031, -0.048, -0.060,      0,      0\n
      0, -0.016, -0.027, -0.023, -0.050, -0.054, -0.058, -0.079, -0.062, -0.057,      0\n
      0, -0.031, -0.052, -0.025, -0.041, -0.054, -0.052, -0.036, -0.060, -0.054,      0\n
      0, -0.081, -0.076, -0.084, -0.058, -0.089, -0.054, -0.043, -0.032, -0.039,      0\n
 -0.046, -0.045, -0.050, -0.057, -0.073, -0.071, -0.041, -0.018, -0.025, -0.057, -0.092\n
      0,  0.002, -0.021, -0.057, -0.071, -0.059, -0.053, -0.044, -0.034, -0.068,      0\n
      0,  0.001, -0.042, -0.058, -0.051, -0.024, -0.027,  0.001, -0.017, -0.067,      0\n
","next":959,"err":0}}
```

The "fileName" and "offset" values are as given in the command. "data" is part or all of the requested data starting at that offset, with line breaks replaced by "\n". "next" is zero if there is no more data in the file, otherwise not all the file data was returned and "next" is the byte offset in the file of the rest of the data. "err" is 0 if the command was successful, otherwise "err" is nonzero and the other fields may or may not be present.

## M37: Simulation mode

Used to switch between printing mode and simulation mode. Simulation mode allows the electronics to compute an accurate printing time, taking into account the maximum speeds, accelerations etc. that are configured.

### Parameters

- **P"filename"** (optional) Simulate printing a file from SD card
- **Fn** (optional, only recognised if P parameter is present) F1 = update the simulation time stored in the file (default), F0 = do not update the file
- **Snn** (only recognised if P parameter is not present) Set simulation mode to nn

### Examples

\

``` cblock
M37 P"MyModel.g" ; run file MyModel.g in simulation mode and update the simulated time stored in the file
M37 S2           ; set the simulation mode to debug
```

### Notes

M37 P"file.gcode" runs the specified file in normal simulation mode and displays the calculated job time when complete.

M37 Sn where n is nonzero enters simulation mode n. n=1 selects debug mode, n=2 selects normal simulation mode, n=3 selects partial simulation mode. All G and M codes will not be acted on, but the time they would take to execute will be calculated if the mode is 1 or 2.

M37 S0 exits simulation mode and prints the total time taken by simulated moves since entering simulation mode.

M37 with no S parameter prints the time taken by the simulation, from the time it was first entered using M37 S1, up to the current point (if simulation mode is still active) or the point that the simulation was ended (if simulation mode is no longer active).

## M38: Compute CRC32 hash of target file

*From 3.6 onwards*

Computes a hash of a file on the SD card and returns a hexadecimal string which is the CRC32 of the file.

### Examples

\

``` cblock
M38 gcodes/myfile.g
```

### Notes

If the file cannot be opened, then the string "Cannot open file:" followed by the file name is returned instead.

In RRF 3.5.1 and earlier, M38 computes the SHA1 hash. This was deprecated and removed from RRF 3.5.2 and later.

## M39: Report SD card information

*Supported in RepRapFirmware 1.21 and later.*

This command returns information about the SD card in the specified slot in the requested format.

### Parameters

- **Pn** SD slot number, default 0
- **Sn** Response format. S0 returns a plain text response, S2 returns a response in JSON format.

### Examples

\

``` cblock
M39       ; report information for SD card 0 in plain text format
M39 P1 S2 ; report information for SD card 1 in JSON format

; example output from RRF 3.7
M39
SD card in slot 0: capacity 3.97GB, partition size 3.96GB, free space 3.81GB, speed 20.00MBytes/sec, cluster size 32kB
M39 S2
{"SDinfo":{"slot":0,"present":1,"capacity":3965190144,"partitionSize":3964665856,"free":3807379456,"speed":20000000,"clsize":32768}}
```

### Notes

In the JSON response, capacity, partition size (RRF 3.4 and later), free space and cluster size are in bytes, and interface speed is in bytes/second.

## M42: Switch I/O pin

RepRapFirmware 3.x

RepRapFirmware 2.x

##### Parameters

- **Pnnn** GPIO port number (set by M950)
- **Snnn** Pin value

##### Examples

\

``` cblock
M950 P0 C"out3" Q500  ; allocate GPIO port 0 to out3 pin, 500Hz
...
M42 P0 S0.5  ; set 50% PWM on GPIO port 0
```

##### Description

M42 switches a general purpose I/O pin which is defined by M950. Use M42 Px Sy to set pin x to value y. The S field may be in the range 0.0-1.0 or \>1.0-255. 0 is off in both cases.

##### Notes

- Before you can use M42 you must create a GPIO port using M950. Then in the M42 command, the P parameter is the GPIO port number.
- The F (PWM frequency) and I (invert PWM) parameters are no longer supported in M42. Instead, use the Q (PWM frequency) and C (pin name, with ! to invert) parameters in M950 when you create the GPIO port.
- No GPIO ports are allocated by default.
- See <a href="/User_manual/RepRapFirmware/RepRapFirmware_overview#firmware-configuration-limits" class="is-internal-link is-valid-page">Firmware configuration limits</a> for the number of inputs and outputs each Duet board and firmware version supports.

##### Parameters

- **Pnnn** Logical pin number
- **Snnn** Pin value
- **Fnnn** PWM frequency (optional)
- **Innn** Invert PWM (optional). I0 (no inversion) is default, I1 inverts.

##### Examples

\

``` cblock
M42 P3 I1 S0.5 F500  ; set Heater 3 pin to 50% PWM at 500Hz, inverted
```

M42 switches a general purpose I/O pin. Use M42 Px Sy to set pin x to value y. The S field may be in the range 0.0-1.0 or \>1.0-255. 0 is off in both cases.

##### Notes

In RRF 2.x, the 'P' pin number reference is an internal firmware reference named "digital pin" which maps to different connector pins depending on the hardware. See <a href="/User_manual/Connecting_hardware/IO_GPIO" class="is-internal-link is-valid-page" target="_blank">Controlling unused IO pins</a> for all the unused pin mappings in RRF 2.x.

For Duet 0.8.5 and 0.6, along with pre-1.16 versions of RepRapFirmware, see the <a href="http://reprap.org/wiki/G-code#M42:_Switch_I.2FO_pin" class="is-external-link" target="_blank" rel="noreferrer">RepRap GCode dictionary M42 entry</a>.

**See also**

<a href="/User_manual/Reference/Gcodes/M280" class="is-internal-link is-valid-page" target="_blank">M280</a>, <a href="/User_manual/Reference/Gcodes/M950" class="is-internal-link is-valid-page" target="_blank">M950</a>

## M73: Set remaining print time

### Parameters

- **Pnn** Percentage of the print that has been completed (not used by RRF)
- **Rnn** Remaining print time in minutes
- **Cnn** Time until user interaction is required, in minutes (supported by RRF 3.6.0 and later)

M73 is generated by some slicers, to inform the firmware about the state of the print so that it can provide a better estimate of the remaining print time.

## M80: ATX Power On

### Parameters

- **C"port_name"** (RRF 3.4.0 and later) Name of the pin used to control the power supply

### Examples

\

``` cblock
M80          ; sets pin in the power on state
M80 C"pson"  ; allocates the pin and sets the pin in the power on state.
M80 C"!pson" ; inverts the PS_ON output for Meanwell power supplies
```

Turns on the ATX power supply from standby mode to fully operational mode using the power supply control pin on the External 5V header. If a deferred power down command was set up using M81 S1 then it is cancelled.

In RRF 3.4.0 and later, M80 reports an error unless you have previously allocated a pin to control power using either M80 or M81 with the C parameter. This would normally be done in the config.g file.

## M81: ATX Power Off

### Parameters

- **C"port_name"** (RRF 3.4.0 and later) Name of the pin used to control the power supply
- **Sn** n=0 turn power off immediately (default), n=1 turn power off when all thermostatic fans have turned off (RepRapFirmware 1.20 and later only). This parameter is optional. The default is to turn off power as soon as the movement queue is empty.
- **Dnnn** Delay powering down for nnn seconds (RRF 3.5 and later only)

### Examples

\

``` cblock
M81 C"pson" ; allocate the PS_ON pin to power control but leave power off
M81         ; turn power off immediately
M81 S1      ; turn power off when all thermostatic fans have turned off
M81 D30 S1  ; turn power off after 30 seconds or when all thermostatic fans have turned off, whichever happens later (RRF 3.5)
```

Turns off the ATX power supply. Counterpart to M80. A deferred power down command (M81 S1) that has not yet happened can be cancelled using M80.

In RRF 3.4 and later, M81 reports an error unless a power control pin has previously been assigned using M80 or M81 with the C parameter. This would normally be done in the config.g file.

## M82: Set extruder to absolute mode

### Examples

\

``` cblock
M82 ; absolute extrusion mode
```

### Description

Makes the extruder interpret extrusion as absolute positions.

> It is strongly recommended to use relative extrusion, not absolute extrusion. This is especially true for multi-tool systems.

### Notes

- RRF maintains a flag for the extruder absolute/relative positioning state. As such, the following is true:
  - Each input channel (SD card, USB, http, telnet etc.) has its own flag for the extruder absolute/relative positioning state.
  - At the end of running config.g at startup, the flag state is copied to all input channels. If no absolute/relative positioning is specified in config.g, the default M82 (absolute) is used.
  - The flag state is saved when a macro starts and is restored when a macro ends. This applies only to macros, not to job files. Changes made during job files persist for the session or until they are changed again.
- In **absolute extrusion mode only** the virtual extruder counter is incremented when an extruder is commanded to move. This single global counter is visible with the "E" parameter of the M114 response and in the object model at `move.virtualEPos`. This counter is also set by G92 E"nn" so G92 E0 sets it to 0. This behaviour is there to allow old slicers and other clients which do not understand multiple tool machines to work with absolute extrusion mode. It does not work well with multiple tools, hence why relative extrusion mode is recommended. The virtual E position is reset when a print is started.

#### Example Behaviour

Single extruder

Multiple extruders

`M82 ; set to absolute mode`\
`M114`\
Response (abridged):\
`.. E:0.000 E0:0.0 ..`\
Note the virtual extruder and Extruder E0 are both at 0 as no movement has been commanded yet. Commanding a move:\
`G1 E10 F300`\
`M114`\
Response (abridged):\
`.. E:10.000 E0:10.0 ..`\
Both counters show the movement.

Now resetting the Virtual E position to 0, followed by a further move:\
`G92 E0`\
`G1 E11 F300`\
`M114`\
Response (abridged):\
`.. E:11.000 E0:21.0 ..`\
So the virtual E position has incremented from 0 to 11, but the E0 counter was not reset by G92 E0, so has continued to count up from 10, so is now at 21.

`M82 ; set to absolute mode`\
`M114`\
Response (abridged):\
`.. E:0.000 E0:0.0 E1:0.0 E2:0.0 ..`\
Note the virtual extruder and Extruder E0, E1 and E2 are all at 0 as no movement has been commanded yet. Commanding a move with T0 selected\
`G1 E10 F300`\
`M114`\
Response (abridged):\
`.. E:10.000 E0:10.0 E1:0.0 E2:0.0 ..`\
Both the Virtual extruder and the E0 counters show the movement.

Switching to T2 (no extrusion in the tool change commands in this example), then commanding another movement:\
`G1 E5 F300`\
`M114`\
Response\
`.. E:5.000 E0:10.0 E1:0.0 E2:-5.0 ..`\
This shows the issue with using absolute extrusion with multiple tools. The virtual extruder was on 10, so in absolute mode the command to move to 5 is a retraction of 5mm, so it is updated from 10 to 5, and the selected extruder (E2) moves back from 0 to -5.

It is possible to work around this by resetting the virtual extruder position using G92 E0 before each tool change. Alternatively, if its state needs to be maintained, then saving the virtual position into a separate global variable for each tool as part of the tfreeN.g tool change macros and then restoring it in the tpostN.g tool change macros should allow this; however, in most cases it's better to use M83.

## M83: Set extruder to relative mode

### Examples

\

``` cblock
M83 ; relative extrusion mode
```

### Description

Makes the extruder interpret extrusion values as relative positions.

### Notes

- RRF maintains a flag for the extruder absolute/relative positioning state. As such, the following is true:
  - Each input channel (SD card, USB, http, telnet etc.) has its own flag for the extruder absolute/relative positioning state.
  - At the end of running config.g at startup, the flag state is copied to all input channels. If no absolute/relative positioning is specified in config.g, the default M82 (absolute) is used.
  - The flag state is saved when a macro starts and is restored when a macro ends. This applies only to macros, not to job files. Changes made during job files persist for the session or until they are changed again.

## M84: Stop idle hold

*Deprecated in RRF 3.6.0 and later. Use M18 to disable motors, and M906 T# to set idle timeout*

### Parameters

- *This command can be used without any additional parameters.*
- **Snnn** Idle Time-out
- X,Y, E0:1.. etc.

### Examples

\

``` cblock
M84            ; Disable all motors
M84 S10        ; Set idle time out to 10 seconds
M84 E0:1:2:3:4 ; Disable specific motors
```

### Description

Stops the idle hold on all axes and extruders, effectively disabling the motor(s) on the specified axis, or all motors, the same as <a href="/User_manual/Reference/Gcodes/M18" class="is-internal-link is-valid-page">M18</a>. Be aware that by disabling idle hold during printing, you will get quality issues.\
Also used to set the idle timeout for all motors. For example, `M84 S10` will idle the stepper motors after 10 seconds of inactivity. The idle current is set by the <a href="/User_manual/Reference/Gcodes/M906" class="is-internal-link is-valid-page">M906</a> I parameter.

### Notes

- For example, `M84 S10` will idle the stepper motors after 10 seconds of inactivity.
- You can disable individual motors with the standard X, Y, Z etc. switches.
- Setting `M84 S0` does NOT mean "never idle hold" (i.e. motors stay on all the time, at full current), and S0 is an invalid setting. The correct way to set no idle hold (i.e. motors are 'always on') is to use the M906 I parameter to set the idle hold to the required level, e.g. `M906 I100`.

## M92: Set axis steps per unit

### Parameters

- *This command can be used without any additional parameters.*
- **Xnnn** Steps per mm for the X drive
- **Ynnn** Steps per mm for the Y drive
- **Znnn** Steps per mm for the Z drive
- **Unnn** Steps per mm for the U drive
- **Vnnn** Steps per mm for the V drive
- **Wnnn** Steps per mm for the W drive
- **Ennn** Steps per mm for the extruder drive(s)
- **Snnn** Defines in which microstepping the above steps per unit are given. If omitted it will use the microstepping currently set by M350. This parameter is supported in RRF \>=2.03.

### Order dependency

If this command refers to any axes other than X, Y and Z then it must be later in config.g than the M584 command that creates those additional axes.

### Examples

\

``` cblock
M92 X80 Y80 Z80
M92 E420:500
```

### Notes

- Allows programming of steps per mm for motor drives. These values are reset to those set in config.g on power on.
- Sending `M92` without any parameters will report the current steps/mm for each axis.
- RepRapFirmware does not support individual motor settings where an axis has multiple motors connected to different stepper drivers. The first parameter specified will be used for all motors on the axis. You should use identical motors on any axis that has more than one motor to avoid unexpected behaviour.\
  Example: If you have two motors on your Z axis, physically connected to Z and E0 stepper drivers, configured with M584 Z2:3, set M92 Z80, not M92 Z80:80
- RepRapFirmware uses floating point maths so it is possible to use floating point numbers for steps/mm.

## M98: Call Macro/Subprogram

### Parameters

- **P"nnn"** Macro filename. If no path is specified, the default folder is /sys.
- **Rn** When M98 is used inside a macro and no P parameter is provided, indicates whether the macro can be paused from this point onwards and subsequently restarted from the beginning. (RRF 3.4 and later, see Notes for usage).

### Examples

\

``` cblock
M98 P"mymacro.g" ; Runs the macro in the file /sys/mymacro.g
M98 P"macro.g" S100 Y"string" ; Runs /sys/macro.g, passes the values for parameters S and Y to the macro

; within macros
M98 R1 ; macro can be paused from this point onwards
```

### Notes

- Macro calls can be nested (i.e. a macro can call another macro). From RRF v3.4.0, the maximum stack depth is 10. This is the maximum number of macro calls and M120 commands that may be nested. If <a href="/User_manual/Tuning/Macros#daemong" class="is-internal-link is-valid-page">daemon.g</a> is running, this will also use up one of them. However, there is also a limit on the number of open files, which is 20 on Duet 3 and 10 on Duet 2. For example, on Duet 2 if you have a print running from SD card and logging enabled, you will be limited to a macro nesting depth of 8.
- **P** parameter:
  - In RRF 3.x and later, quotation marks around the filename are mandatory. In RRF2.x and earlier, the filename can be enclosed in quotes if required. See <a href="/User_manual/Reference/Gcodes#quoted-strings" class="is-internal-link is-valid-page" target="_blank">Quoted Strings</a> for details.
  - The filename may include a path to a subdirectory. For relative paths, the default folder is /sys. Absolute file paths are also supported starting with "0:/" for the internal SD card or "1:/" for the external SD card if fitted.
  - If the P parameter is provided then any additional parameters will be passed to the macro. In RRF 3.3 and later M98 supports additional parameters used to pass information to the macro being called. See the <a href="/User_manual/Reference/Gcode_meta_commands#macro-parameters" class="is-internal-link is-valid-page" target="_blank">GCode Meta Commands, Macro parameters</a> documentation for the details.
- **R** parameter: this is used within a macro file to indicate whether the macro can be paused from this point on.
  - 0 = (default) remainder of current macro cannot be paused. By default, a macro cannot be paused except in the case of power failure.
  - 1 = remainder of current macro can be paused **and the macro restarted from the beginning after resuming**.
  - **Do not use R1 in system macros** such as tool change macros, homing macros, pause.g or resume.g.

## M99: Return from Macro/Subprogram

### Examples

\

``` cblock
M99
```

Returns from an M98 call. This is not required to return from the end of a macro, as the macro naturally returns at the end of the file.

RepRapFirmware closes the currently active macro file. If a nested macro is being run, RepRapFirmware goes up one stack level.

## M101: Un-retract filament

Supported as part of compatibility with Simplify3D firmware retraction commands.

Same behaviour as G11 (unretract)

Must select "Generate M101, M102, M103" in Simplify3D.

## M102: Turn extruder on (ignored)

Supported as part of compatibility with Simplify3D firmware retraction commands. Command is accepted and ignored as it serves no function in RRF.

Must select "Generate M101, M102, M103" in Simplify3D.

## M103: Retract filament

Supported as part of compatibility with Simplify3D firmware retraction commands.

Same behaviour as G10 without parameters (retract)

Must select "Generate M101, M102, M103" in Simplify3D.

## M104: Set Extruder Temperature

### Parameters

- **Snnn** target temperature
- **Tn** optional tool number

### Examples

\

``` cblock
M104 S190
M104 S220 T1
```

The first example sets the active and standby temperature of the current tool to 190<sup>o</sup>C and returns control to the host immediately (*i.e.* before that temperature has been reached by the extruder). If no tool is active, it will apply to the lowest non-negative tool number.

The second example sets the active and standby temperatures of tool 1 to 220<sup>o</sup>C. If tool 1 is off, it will be set to standby as well (resulting in tool 1 heating up to the temperature given).

See also <a href="/User_manual/Reference/Gcodes/M109" class="is-internal-link is-valid-page" target="_blank">M109</a>.

This command is deprecated in RRF for multi-tool machines because the G10/M568 commands provide more control, for example separate active and standby temperatures. However, it is widely generated by slicers so RRF will continue to support it.

## M105: Get Extruder Temperature

### Parameters

- *This command can be used without any additional parameters.*

### Examples

\

``` cblock
M105
```

Request the temperature of the current extruder and the build base in degrees Celsius. Reports the current and target temperatures of all active heaters.

### Notes

Use <a href="/User_manual/Reference/Gcodes/M409" class="is-internal-link is-valid-page" target="_blank">M409</a> to get status information in JSON format.

## M106: Fan On

RepRapFirmware 3.x

RepRapFirmware 2.x

##### Parameters

- **Pnnn** Fan number (optional, defaults to 0). Relates to the fan number created by M950.
- **Snnn** Fan speed (0.0-1.0 or \>1.0-255, 0 is off in both cases)
- **Lnnn** Set the minimum fan speed (0.0-1.0 or \>1.0-255, 0 is off in both cases) when a non-zero fan speed is requested.
- **Xnnn** Set the maximum fan speed (0.0-1.0 or \>1.0-255, 0 is off in both cases) when a non-zero fan speed is requested.
- **Bnnn** Blip time - fan will be run at full PWM for this number of seconds when started from standstill. Default is B0.1 which means that there is a 100ms burst after starting the fan.
- **Hnn:nn:nn...** Enable thermostatic mode and select sensor(s) monitored. H-1 disables thermostatic mode. Relates to the sensor number(s) created by M308.
- **Rnnn** Restore fan speed to the value it had when the print was paused (R1) or the last time the fan speed was set and no P parameter was provided (R2).
- **Tnnn** or **Tnn:nn** Set thermostatic mode trigger temperature, or temperature control range
- **C"name"** Set custom name for this fan (supported in RRF \>= 2.01)

##### Examples

\

``` cblock
M106 S127
M106 P1 T45 S0.7 H1:2 ; (RRF 3.3 and earlier, see notes)
M106 P1 T45 H1:2 X0.7 ; (RRF 3.4 and later, see notes)
M106 P1 T40:50 H1:2
```

The first example turns on the default cooling fan at half speed. The second (RRF 3.3 and earlier) and third (RRF 3.4 and later) examples set the second fan to a thermostatic fan for sensors 1 and 2 (e.g. the extruder heaters in a dual-nozzle machine) such that the fan will be on at 70% PWM when either hot end is at or above 45C. The third example also sets up a thermostatic fan, but this time it runs in proportional mode; fan speed scales from 0% to 100% as temperature rises from 40C to 50C.\
\

``` cblock
M308 S10 Y"mcu-temp" A"MCU"                      ; defines sensor 10 as MCU temperature sensor
M308 S11 Y"drivers" A"Duet stepper drivers"      ; defines sensor 11 as stepper driver temperature sensor
M950 F2 C"out6" Q100                             ; create fan 2 on pin out6 and set its frequency
M106 P2 H10:11 T40:70                            ; set fan 2 value
```

This example sets up an electronics cooling fan that starts to turn on when the MCU temperature reaches 40C and reaches full speed when the MCU temperature reaches 70C or if any stepper drivers report that they are over-temperature. The sensors are defined with M308, the fan with M950, then the fan is configured with M106. See <a href="/User_manual/Connecting_hardware/Temperature_configuring_mcu_temp#firmware-configuration" class="is-internal-link is-valid-page" target="_blank">Configuring the on-board MCU and stepper driver temperature sensors</a> for further guidance.

##### RepRapFirmware 3 Notes

- The A (logical pin number), F (fan PWM frequency) and I (invert PWM) parameters are no longer supported. Instead, specify the corresponding parameters in the M950 command when you create the fan.
- The **P** parameter relates to the fan number created by M950, NOT the fan pin number on the board as in RRF2.x.
- The **H** parameter relates to the sensor number(s) created by M308, not the temperature sensor pin number on the board as in RRF2.x.
- From RRF 3.4, when a fan is configured as thermostatic using M106, the S parameter is now ignored. If a single T value is given, then when the temperature is above the T parameter the fan will run at the PWM specified by the X (maximum PWM) parameter (default 1.0). In RRF 3.3 and earlier, the fan will run at the PWM specified by the S parameter.
- If a fan is configured to trigger on a sensor that represents a stepper driver over-temperature flag (i.e. M308 ... Y'drivers'), then when the fan turns on it will delay the reporting of an over-temperature warning for the corresponding drivers for a few seconds, to give the fan time to cool the driver down.
- If you were using the PB6 tacho input on Duet 2 WiFi/Ethernet running RRF 2.x, you must declare this in an M950 command for the fan concerned in RRF 3.x.

Example\
\

``` cblock
; RRF 2.x code
M106 P2 I1 F25000  ; fan 2 is a 4-wire PWM fan so invert it and use high PWM frequency. Tacho connected to PB6 on expansion connector. PB6 is defined by default.

; RRF 3.x code
M950 F2 C"!Fan2+exp.pb6" Q25000  ; fan 2 is a 4-wire PWM fan so invert it, use high PWM frequency, tacho connected to PB6 on expansion connector
```

##### Parameters

- **Pnnn** Fan number (optional, defaults to 0). (In RRF2 this relates to the fan pin number on the board)
- **Snnn** Fan speed (0.0-1.0 or \>1.0-255, 0 is off in both cases)
- **Innn** Invert PWM (I1), disable fan (I-1), or normal mode (I0, default)
- **Fnnn** Fan PWM frequency
- **Lnnn** Set the minimum fan speed (0.0-1.0 or \>1.0-255, 0 is off in both cases) when a non-zero fan speed is requested.
- **Xnnn** Set the maximum fan speed (0.0-1.0 or \>1.0-255, 0 is off in both cases) when a non-zero fan speed is requested. (supported in RRF \>= 2.02)
- **Bnnn** Blip time - fan will be run at full PWM for this number of seconds when started from standstill. Default is B0.1 which means that there is a 100ms burst after starting the fan.
- **Hnn:nn:nn...** Enable thermostatic mode and select heaters monitored. H-1 disables thermostatic mode. (In RRF2 this relates to the sensor number(s) created by M308, not the temperature sensor pin number on the board)
- **Rnnn** Restore fan speed to the value it had when the print was paused (R1) or the last time the fan speed was set and no P parameter was provided (R2).
- **Tnnn** or **Tnn:nn** Set thermostatic mode trigger temperature, or temperature control range
- **C"name"** Set custom name for this fan (supported in RRF \>= 2.01)
- **Ann** Logical pin number that this fan is connected to (supported in RRF \>= 2.02) (not supported in RRF3, use M950)

##### Examples

\

``` cblock
M106 S127
M106 P1 T45 S0.5 H1:2
M106 P1 T40:50 H1:2
M106 P2 T45:65 H100:101:102
```

The first example turns on the default cooling fan at half speed. The second example sets the second fan to a thermostatic fan for heaters 1 and 2 (e.g. the extruder heaters in a dual-nozzle machine) such that the fan will be on at 70% PWM when either hot end is at or above 45C. The third example also sets up a thermostatic fan, but this time it runs in proportional mode. The fourth example sets up an electronics cooling fan that starts to turn on when the MCU temperature (virtual heater 100) reaches 45C and reaches full speed when the MCU temperature reaches 65C or if any TMC2660 drivers (virtual heaters 101 and 102) report that they are over-temperature.

##### RepRapFirmware 2 Notes

- The **F** parameter sets the fan PWM frequency, in Hz. The default is F250, which works with most fans; try F100 or lower if you find that you can't control the speed of your fan. This parameter is ignored for fans connected to the fan outputs of a DueX2 or DueX5 because those outputs don't support variable PWM frequency.
- The **I** parameter causes the fan output signal to be inverted if its value is greater than zero. This makes the cooling fan output suitable for feeding the PWM input of a 4-wire fan via a diode. If the parameter is present and zero, the output is not inverted. If the I parameter is negative then in RRF 1.16 and later the fan is disabled, which frees up the pin for use as a general purpose I/O pin that can be controlled using M42.
- The **A** parameter can be used to assign a fan to a different output pin, for example a spare heater output (use an M307 command to disable the heater and free up the pin first).
- In firmware versions 1.19 and later, fans can respond to virtual heaters (which have heater numbers 100 upwards) as well as real heaters. If a fan is configured to trigger on a virtual heater whose sensor represents TMC2660 driver over-temperature flags, then when the fan turns on it will delay the reporting of an over-temperature warning for the corresponding drivers for a few seconds, to give the fan time to cool the driver down.

### Notes - all firmware versions

- The parameter **S** declares the PWM value (0.0-1.0 or \>1.0-255, 0 is off in both cases). **M106 S0** turns the fan off.
- If an **S** parameter is provided but no other parameter is present, then the speeds of the print cooling fans associated with the current tool will be set (see the F parameter in the M563 command). If no tool is active then the speed of Fan 0 will be set.
- The **R** parameter allows the fan speed to be set to a remembered value. When a pause is commanded, the speed of the print cooling fan for the current tool is remembered in restore point 1. When a tool change is commanded, the speed of the print cooling fan for the current tool is remembered in restore point 2. Either way, if no tool is active then the speed of fan 0 is remembered. These remembered speeds can be recalled using parameter **R1** or **R2** in a subsequent M106 command. In particular, using **M106 R1** in the resume.g macro allows the pause.g macro to switch off the fans and have them resume when the print is resumed. Similarly, using **M106 R2** in tpost#.g files allows the configured fan speed to be passed between tools, which is useful on multi-extruder printers where the slicing software may not specify the fan speed on tool change.
- The **T** and **H** parameters allow a fan to be configured to operate in thermostatic mode, for example to use one of the fan channels to control the hot end fan. In this mode the fan will be on when the temperature of any of the sensors listed in the **H** parameter is at or above the trigger temperature set by the **T** parameter, and off otherwise. Thermostatic mode can be disabled using parameter **H-1**. In RRF 3.4 and later, the fan will run at the PWM specified by the **X** (maximum PWM) parameter (default 1.0). In RRF 3.3 and earlier, the fan will run at the PWM specified by the **S** parameter.
- In firmware 1.19 and later, the **T** parameter may be of the form **Taaa:bbb** where *aaa* is the temperature at/below which the fan should be fully off and *bbb* is the temperature at which the fan should be fully on. The PWM will be set proportionally if the temperature is between these limits.
- The **B** parameter sets the time for which the fan will be operated at full PWM when started from cold, to allow low fan speeds to be used. A value of 0.1 seconds is usually sufficient.
- The **L** parameter defines the minimum PWM value that is usable with this fan. If a lower value is commanded that is not zero, it will be rounded up to this value.
- The **X** parameter defines the maximum PWM value that is usable with this fan. The requested PWM value (**S** parameter) is scaled to be between 0 and **X** parameter value, and rounded up to the minimum if defined (**L** parameter). For example, if **X128** is set, **S255** will set PWM to 128; **S128** will set PWM to 64.

## M107: Fan Off

Deprecated in RepRapFirmware. Use M106 S0 instead.

*Note that M107 will turn off the print cooling fan(s) associated with the current tool (see the F parameter in the M563 command).*

## M108: Cancel Heating

### Description

Cancel the wait for a temperature or temperatures to be reached on heating or cooling.

Breaks out of an M109, M116, M190 or M191 wait-for-temperature loop, continuing the print job.

### Notes

- Use this command with caution! If cold extrusion prevention is enabled (see M302) and the extruder temperature is too low, this will start "printing" without extrusion. If cold extrusion prevention is disabled and the hot end temperature is too low, the extruder may jam.
- M108 will only work if sent from an input channel that is not blocked. So if you send e.g. M109 or M190 from the DWC console and then send M108 from that console, the M108 will be blocked by the M109 or M190.

## M109: Set Extruder Temperature and Wait

### Parameters

- **Snnn** minimum target temperature, waits until within 1.5C of target if heating
- **Rnnn** accurate target temperature, waits until within 1.5C of target if heating or cooling down
- **Tn** optional tool number

### Examples

\

``` cblock
M109 S215
```

Deprecated in RRF, but widely generated by slicers. To get the same behaviour, use G10/M568 followed by M116.

To better support slicers that don't select a tool when doing a single-extrusion print, RRF will always select a tool when processing M109. If the T parameter is present, that tool will be selected. If no T parameter is present and no tool is already selected, the tool with the lowest non-negative tool number will be selected (typically tool 0).

*Note: M109 will not wait for temperatures below 40C because in many cases they may never be reached due to ambient temps. So if you want to wait for a hot end to cool, use 41C or higher.*

## M110: Set Current Line Number

### Parameters

- **Nnnn** Line number

### Examples

\

``` cblock
M110 N123
```

RepRapFirmware accepts this command but takes no action. It takes the line number of each line from the N field at the start of that line, if there is one, and does not check that line numbers are consecutive.

## M111: Set Debug Level

### Parameters

- **Pnn** Debug module number
- **Sn** Debug on (S1), off (S0). S0 is equivalent to D0. S1 is equivalent to D{0xFF} (RRF 3.6.0 and later) or turns on all debug flags (RRF 3.5.x).
- **Dnnn** Set/clear individual debug flags for the specified module
- **Bnnnn**
  - RRF 3.6.0 and later: Selects the CAN-connected expansion/tool board
  - RRF 3.5.x: Redirect debug output and allocate buffer memory size
- **Fnnnn** Redirect debug output and allocate buffer memory size (RRF 3.6.0 and later)

#### SBC mode

From v3.6.0, `M111 P-1` can be used to set debug logging parameters for DCS in SBC mode. Additional parameters for `M111 P-1` include:

- **Snnn** Set debug level (one of `trace`, `debug`, `info`, `warning`, `error`, `fatal`)
- **Onnn** Output log messages as generic messages via DWC (e.g. `O1`)

### Examples

\

``` cblock
M111
M111 P4 S1 ; enable all debugging for module 4
M111 P4 D2 ; enable just bit 1 debugging information for module 4
M111 B1024 ; allocate a 1K debug buffer (RRF 3.5.x)
```

### Description

Enable or disable debugging features for the module number specified by the P parameter. M111 without parameters lists all the modules, their numbers, and whether debugging is enabled for each.

The details of what debugging information is output when debugging is enabled vary from one firmware revision to another, so it is not specified here.

### Notes

- Print quality may be affected when debug output is enabled because of the volume of data sent to USB.
- Debug output is normally sent to the USB port (the first USB channel in RRF 3.7 and later), and any debug output generated from an interrupt service routine is discarded. You can use M111 with the F (RRF 3.6.0 or later) or B (RRF 3.5.x) parameter to allocate a debug buffer, in which case debug output is written to the buffer (even when it comes from an interrupt service routine) and is later extracted and written to the USB port. The F (or B) parameter is the debug buffer size in bytes and must be an exact power of 2. Debug data that can't be written to the buffer because it is full is discarded.
- After the F (RRF 3.6.0 or later) or B (RRF 3.5.x) parameter is used to allocate a debug buffer, if excessive amounts of debug data are generated then HTTP disconnections may occur.
- Debug output should normally be used only for debugging firmware, or when instructed to help with diagnosis of particular issues.

## M112: Emergency Stop

### Examples

\

``` cblock
M112
```

Any moves in progress are immediately terminated, then Duet shuts down. All motors and heaters are turned off. PSU power (if controlled by the Duet via the PS_ON pin) is NOT turned off, to allow any always-on fans to continue to run. The Duet can be started again by sending M999, pressing the reset button or power cycling the board. See also <a href="/User_manual/Reference/Gcodes/M0" class="is-internal-link is-valid-page" target="_blank">M0 - stop or unconditional stop</a> and <a href="/User_manual/Reference/Gcodes/M1" class="is-internal-link is-valid-page" target="_blank">M1 - sleep or conditional stop</a>. To turn off PSU power via the PS_ON pin in an emergency stop, make a trigger macro that includes M81 before M112; see <a href="/User_manual/Connecting_hardware/IO_E_stop" class="is-internal-link is-valid-page" target="_blank">User manual: Connecting an emergency stop</a>.

When the PanelDue emergency stop button is pressed, PanelDue sends M112 followed by the bytes 0xF0 0x0F. RRF checks for these two bytes as each character is received on the serial port, so it acts on the emergency stop without waiting for earlier commands in the input buffer to be processed. RRF 3.7 and later check for them on both serial ports, except on a port that is in Device mode (M575 S7). Earlier versions check for them on the first serial port only.

## M114: Get Current Position

### Examples

\

``` cblock
M114
```

This reports the X, Y, Z (and U, V, W, A, B, C if configured) and E coordinates to the host. The axis coordinates reported are those at the end of the most recent move command that RRF has processed. That move may still be in progress or waiting in the movement queue.

For example, the machine returns a string such as:\
\

``` cblock
X:10.000 Y:20.000 Z:5.000 E:51.000 E0:51.0 E1:0.0 Count 800 1600 2000 Machine 10.000 20.000 5.000 Bed comp 0.000
```

The first E value (without an extruder number) is the current virtual extruder position, and is included for the benefit of GCode senders that don't understand multiple extruders. Note that the virtual extruder position is only incremented in absolute extrusion mode (M82); it can also be accessed in the object model at `move.virtualEPos`. G92 E"nn" sets the virtual extruder position to the number specified as "nn". The virtual E position is reset when a print is started, as are the individual E0, E1, etc. counters. See the M82 section of this page for more information on absolute extrusion, the virtual extruder concept, and why it is generally better to use relative extrusion.

The E0, E1 etc. values are for each individual extruder.

The Count values are the microstep positions of each individual motor or motor group. The Machine values are the machine axis coordinates, which are calculated from the user coordinates by accounting for workplace coordinate offsets, bed compensation, axis skew compensation, babystepping and Z lift.

Note: there is no agreed definition of what the response to M114 should be. We try to keep the M114 response compatible with other firmwares as far as we can, but this is not always possible. Users writing applications which need to fetch current positions from RepRapFirmware 3 are recommended to use object model queries instead.

## M115: Get Firmware Version and Capabilities

### Parameters

- *This command can be used without any additional parameters.*
- **Bnnn** Board number (RRF v3.x and later, Duet 3 only)
- **Pnnn** Electronics type (support for P parameter removed from RRF 3.5 and later)

### Examples

\

``` cblock
M115
FIRMWARE_NAME: RepRapFirmware for Duet 3 MB6HC FIRMWARE_VERSION: 3.7.0 ELECTRONICS: Duet 3 MB6HC v1.02c or later FIRMWARE_DATE: 2026-10-08 12:18
```

\

``` cblock
M115 B1
Duet EXP3HC rev 1.03 or later firmware version 3.7.0 (2026-10-08 09:59:12)
```

### Description

Request the Firmware Version and Capabilities of the current microcontroller. See the <a href="/User_manual/Reference/Gcodes/M409" class="is-internal-link is-valid-page">M409</a> command for a more comprehensive report on machine capabilities (<a href="/User_manual/Reference/Gcodes/M408" class="is-internal-link is-valid-page">M408</a> in RRF 3.2 and earlier).

### Notes

The **B** parameter is used on Duet 3 only, in RRF v3.x and later. M115 can take an optional B (board number) parameter which is the CAN address of the board to be queried, default 0 (i.e. main board).

The **P** parameter is no longer supported, and has been removed from RRF 3.5 and later, to save memory on Duet 2. It is used to tell the firmware about the hardware on which it is running, if RRF can't identify it. Should only be used in config.g, if you're having problems. If the P parameter is present then the integer argument specifies the hardware being used.

- In RRF v2.x to v3.4.x, only Duet 2 hardware could be specified. This was mainly used for internal testing.
- In RRF v1.x, the following are supported on first-generation Duets:
  - M115 P0 - Automatic board type selection if supported, or default if not
  - M115 P1 - Duet 0.6
  - M115 P2 - Duet 0.7
  - M115 P3 - Duet 0.85

## M116: Wait for temperature to be reached

### Parameters

- *This command can be used without any additional parameters.*
- **Pnnn** Tool number. In RRF 3.7.0 and later this may be a colon-separated list of tool numbers (e.g. P0:1), and P without a value waits for all tools
- **Hnnn** Heater number, or a colon-separated list of heater numbers (e.g. H0:1)
- **Cnnn** Chamber number, or a colon-separated list of chamber numbers. C without a value waits for all chamber heaters
- **Snn** Tolerance in degC (firmware 2.02/1.23 and later, default 1.5)

### Examples

\

``` cblock
M116
M116 P1
M116 H0 S5
```

The first example waits for *all* bed, chamber, and tool heaters to arrive at their set values. Note that in RRF 3.5.0 and later, the scope of tool heaters to wait for is limited to the heaters of the currently selected tool of the selected motion system. In RRF 3.7.0 and later, M116 without parameters waits for the tools of the invoking motion system and tools not used by any motion system, plus bed and chamber heaters; tools in use by another motion system are not waited for.

The second shows the optional 'P' parameter that is used to specify a tool number. If this parameter is present, then the system only waits for temperatures associated with that tool to arrive at their set values. This is useful during tool changes, to wait for the new tool to heat up without necessarily waiting for the old one to cool down fully. In RRF 3.7.0 and later, several tools can be specified (e.g. M116 P0:1), and M116 P without a tool number waits for all defined tools.

The third example waits for the bed to reach its temperature +-5 degC.

See also M109.

Recent versions of RepRapFirmware also allow a list of the heaters to be specified using the 'H' parameter, and if the 'C' parameter is present, this will indicate that the chamber heater should be waited for.

'S' parameter sets the temperature tolerance, default 1.5 degC.

*Note: M116 will not wait for temperatures below 40C because in many cases they may never be reached due to ambient temps. So if you want to wait for a hot end or bed to cool, use 41C or higher.*

## M117: Display Message

### Examples

\

``` cblock
M117 Hello World
M117 "Hello world"
```

This causes the given message to be shown in the status line on an attached LCD, or if no LCD is attached, this message will be reported on the web interface. Quotation marks around the string to be displayed are recommended but not mandatory.

RRF \>= 3.2.0: All messages sent via M117 will be logged with log level INFO if logging is enabled at least at log level INFO.

*Note: Due to the way M117 messages are communicated, messages sent in quick succession may not all display. Use M118 for those cases.*

## M118: Send Message to Specific Target

Supported in RepRapFirmware 1.21 and later.

### Parameters

- **Pnnn** Message type: 0 = Generic \[default\], 1 = USB, 2 = PanelDue/UART, 3 = HTTP, 4 = Telnet, 5 = second UART, 6 = MQTT Client \[RRF 3.5 and later on WiFi-equipped Duet 3 boards, or RRF 3.6 and later on all Duet 3 boards\], 7 = second USB channel \[RRF 3.7 and later on Duet 3 boards\] (optional)
- **S"msg"** Message to send, limit of 255 characters
- **Lnnn** Log level of this message (0 = do not log this line, 1 = log as WARN, 2 = log as INFO, 3 = log as DEBUG (default)) (RRF 3.2 and later)
- **T"topic"** The topic to publish the message under (only valid on MQTT Client message).
- **Qnn** The QOS level of the message to publish, from `0` to `2` (only valid for MQTT Client message, optional). Defaults to `0` if not specified.
- **Rn** Set publish retain flag, `1` or `0` (only valid for MQTT Client message, optional). Defaults to `0` if not specified.
- **Dn** Set publish duplicate flag, `1` or `0` (only valid for MQTT Client message, optional). Defaults to `0` if not specified.

### Examples

\

``` cblock
M118 S"Hello Duet"
M118 S"Hello Logfile" L1
M118 P0 S"Hello Logfile and DWC" L1
M118 S"Don't log me" L0
M118 S"My MQTT Message" T"My-MQTT-Topic"
```

This code may be used to send messages to a specific target. Basically it is a simple wrapper for RepRapFirmware's Platform::Message method.

Note that the implementation in RepRapFirmware always requires the S-parameter to be passed. If it is omitted, an error will be reported.

The second example shows how to send a message to the log file in log level WARN instead of the default log level DEBUG.

The third example shows how to prevent a message from being logged.

Note that a message only having the **Lnnn** parameter but no **Pnnn** parameter will only go to the log file (if the log level matches the current log level of the system) and will not be sent to other outputs. If you want it to show on DWC as well then send:\
\

``` cblock
M118 P0 S"message" L1
```

**Note**: messages that exceed **255 characters** will be truncated or rejected.

## M119: Get Endstop Status

### Examples

\

``` cblock
M119
```

Returns the current state of the configured endstops. Takes into account any 'inverted endstop' settings, so one can confirm that the machine is interpreting the endstops correctly.

## M120: Push

### Examples

\

``` cblock
M120
```

Push the state of the machine onto a stack. Called automatically when a macro file is run. It pushes the following values on the stack:

1.  Current feedrate
2.  Whether moves (and separately extrusion) are relative or absolute
3.  Whether distances are in inches or mm (G20/G21)
4.  The selected plane for arc moves (G17/G18/G19)
5.  The motion system selected by M596

## M121: Pop

### Examples

\

``` cblock
M121
```

Recover the last state pushed onto the stack.

## M122: Diagnose

### Parameters

- *This command can be used without any additional parameters.*
- **Pnnn** report specific information (See Notes)
- **Bnnn** Board number (RRF3/Duet 3 only, see Notes)
- **"DSF"** Immediate DSF diagnostics (RRF3/Duet3 only with attached SBC)

### Examples

\

``` cblock
M122
```

Sending an M122 causes the RepRap to transmit diagnostic information.

### Notes

The 'P' parameter is used to report specific information. The details vary between releases. As at RepRapFirmware version 3.7.0 they are:

- P1 print summary test report. Parameters:
  - required parameters: **Taa:bb** = min/max accepted MCU temperature reading, **Vaa:bb** = min/max VIN voltage reading
  - optional parameter: **Waa:bb** = min/max 12V regulator voltage reading if applicable (required if the board monitors the 12V rail)
  - optional parameter: **Faa:bb** = min/max inductive sensor frequency in kHz (required if the board has an inductive sensor chip)
  - NOTE: M122 P1 subfunction is provided for factory testing purposes only, so the details are liable to be changed without notice
- P100 print a summary of recent moves (only if move logging is enabled in the firmware build)
- P101 print the status of an attached DueX expansion board (Duet 2 only)
- P102 print how long it takes to evaluate square roots, cube roots (Duet 3 MB6HC only) and sine and cosine. Expansion boards time square roots only
- P104 print how long it takes to write a file to the SD card (specify the file size in Mbytes in the S parameter, default 10; C1 also calculates a CRC of the data written)
- P105 print the sizes of various objects used by RepRapFirmware
- P106 print the addresses of various objects used by RepRapFirmware
- P107 time a CRC-32 operation
- P108 time how long it takes to read the step clock
- P109 generate an under-voltage event to test the pause-on-low-power function
- P110 print how long it takes to solve some cubic equations (Duet 3 MB6HC only, RepRapFirmware 3.7 and later)
- P111 print how long it takes to solve some quartic equations (Duet 3 MB6HC only, RepRapFirmware 3.7 and later)
- P900 allocate all free output buffers, to test the response to running out of output buffers. The buffers are not released until the board is reset

The following 'P' parameters are supported by the **LPC and STM32 Port of RepRapFirmware Only**

- P200 - Lists all of the pins allocated by the firmware and/or board.txt

The following P parameter is supported on boards that use Arm Cortex M4 processors:

- P500 Sn - n=0 disables the processor write buffer; n=1 enables it, which is the default at power up. If the S parameter is missing then the current enable/disable state is reported. Disabling the write buffer reduces performance, but can help when debugging if the processor resets and the M122 reset data indicates that the cause was an imprecise exception. Disabling the write buffer will usually make the exception precise in future. On expansion boards (B parameter), P500 reports the state, P501 disables the write buffer and P502 enables it.

Note: do not use M122 with a P parameter of 1000 or greater. Most of these values are used to test the error reporting facilities and deliberately cause the firmware to crash. As at firmware 3.7.0 these are:

- P1001 cause a watchdog reset
- P1002 test what happens when a module gets stuck in a spin loop
- P1003 test what happens when we write a blocking message to USB
- P1004 test integer division by zero
- P1005 test the response to an unaligned memory access
- P1006 test the response to accessing an invalid region of memory
- P1007 read/write 32-bit words: A = address, R = number of 32-bit words (optional, default 1), V = value to write (optional)
- P1008 allocate memory until the firmware runs out, to test the out-of-memory handling
- P1009 leave an I2C slave device holding SDA low, to test that the I2C bus recovers (RepRapFirmware 3.6.4 and later). Supported on Duet 2 with a DueX2/DueX5 attached and, with the B parameter, on expansion boards with an I2C accelerometer, e.g. M122 B120 P1009

The 'B' parameter is used in RepRapFirmware 3 on Duet 3 only, to report diagnostic information from connected boards. The B (board number) parameter is the CAN address of the board to be queried, default 0 (i.e. main board). Example:\
\

``` cblock
M122 B1

Diagnostics for board 1:
Duet EXP3HC rev 1.01 or earlier firmware version 3.7.0 (2026-10-08 09:59:12)
Bootloader ID: not available
All averaging filters OK
Never used RAM 169588, free system stack 164 words
Tasks: Move(3,nWait 7,0.0%,122) TMC(2,nWait 6,7.8%,55) HEAT(2,nWait 6,0.0%,121) CanAsync(5,nWait 4,0.0%,70) CanRecv(3,nWait 1,0.0%,72) CanClock(5,nWait 1,0.0%,62) MAIN(1,running,90.9%,409) IDLE(0,ready,0.0%,39) AIN(2,delaying,1.2%,261), total 100.0%
Owned mutexes:
Last reset 00:07:25 ago, cause: software
Last software reset data not available
Moves scheduled 6213, hiccups 0 (0.00/0.23ms), segs 7, step errors 0 (types 0x0), maxLate 0 maxPrep 19, ebfmin 0.00 max 0.00
Phase step loop runtime (us): min=4, max=14, frequency (Hz): min=1786, max=2311
Sync err accum 323, peak jitter -4/17, peak Rx delay 209, resyncs 0/0,
VIN voltage: min 24.3, current 24.3, max 24.4
V12 voltage: min 12.1, current 12.2, max 12.2
MCU temperature: min 32.8°C, current 33.0°C, max 33.2°C
Driver 0: pos 356367, 423.7 steps/mm, ok, SG min 0, mspos 504, reads 5723, writes 18 timeouts 0
Driver 1: pos 0, 80.0 steps/mm, standstill, SG min n/a, mspos 792, reads 5729, writes 12 timeouts 0
Driver 2: pos 0, 80.0 steps/mm, standstill, SG min n/a, mspos 792, reads 5730, writes 12 timeouts 0
CAN messages queued 4197, send timeouts 0, received 10122, lost 0, ignored 0, errs 0, boc 0, free buffers 38, min 38, error reg 0
dup 0, oos 0/0/0/0, rxMotionDelay 299, adv 35425/71013
Connection timeout 10s, sync losses 0, timeout shutdowns 0
Accelerometer: none
=== Filament sensors ===
Interrupt 1 to 4us, poll 2 to 146us
Driver 0: pos 2160.0, errs: frame 0 parity 0 ovrun 0 pol 0 ovdue 0
```

## M135: Set PID sample interval

*Available only in RRF 2.02 and earlier. In RRF 2.03 and later the interval is fixed at 250ms.*

### Parameters

- **Snnn** Heat sample time in milliseconds

### Examples

\

``` cblock
M135 S300
```

Set the PID to measure temperatures and calculate the power to send to the heaters every 300ms.

## M140: Set Bed Temperature (Fast) or Configure Bed Heater

### Parameters

- **Pnnn** (RRF 1.20 and later) Bed heater slot, default 0
- **Hn\[:n:...\]** Heater number(s); from RRF 3.7 multiple heaters can be assigned to a slot using a colon-separated list
- **Snnn** Active/Target temperature
- **Rnnn** Standby temperature

### Order dependency

In RRF3 an M140 command with H parameter (other than H-1) must come after the M950 command that creates that heater, and before any M143 command that sets a temperature limit for that heater.

### Examples

\

``` cblock
M140 H0        ; bed heater slot 0 uses heater 0
M140 P1 H1     ; bed heater slot 1 uses heater 1
M140 H0:1:2    ; bed heater slot 0 uses heaters 0, 1 and 2 (RRF 3.7 and later)
M140 H-1       ; remove all heaters from bed heater slot 0
M140 P1 H-1    ; remove all heaters from bed heater slot 1
M140 S55       ; set bed temperature to 55C
M140 S65 R40   ; set bed temperature to 65C and bed standby temperature to 40C
M140 S-273.1   ; switch off bed heater
```

The first example informs the firmware that bed heater slot 0 (implied, because no P parameter is provided) uses heater 0.\
The second example informs the firmware that bed heater slot 1 (P1) uses heater 1.\
The third example assigns heaters 0, 1 and 2 to bed heater slot 0; when a temperature is set for that slot, all three heaters will be controlled together.\
The fourth example removes all heaters from bed heater slot 0 (the default when no P parameter is given). Use `M140 P<slot> H-1` to clear a different slot.\
The fifth example sets the temperature of the bed heater to 55<sup>o</sup>C and returns control to the host immediately (*i.e.* before that temperature has been reached by the bed).\
The sixth example sets the bed temperature to 65<sup>o</sup>C and the bed standby temperature to 40<sup>o</sup>C.\
The seventh example sets the active/target bed temperature to absolute negative temperature (-273 or lower). This switches off the bed heater.

### Notes

- If a temperature close to absolute zero is set (strictly less than -273°C in RRF 3.3 and earlier, less than or equal to -273°C in RRF 3.4.0 and later), the bed heater will be switched off.
- The 'H' parameter sets the heated bed heater number(s). If no heated bed is present, a negative value may be specified to disable it. M140 commands with H parameters would normally be used only in the config.g file.
- **From RRF 3.7:** Multiple heaters can be assigned to a single bed heater slot by providing a colon-separated list of heater numbers in the H parameter (e.g. `M140 H0:1:2`). All heaters in a slot are controlled together when setting temperatures.
- See <a href="/User_manual/RepRapFirmware/RepRapFirmware_overview#firmware-configuration-limits" class="is-internal-link is-valid-page">Firmware configuration limits</a> for the number of bed heaters each Duet board and firmware version supports.

## M141: Set Chamber Temperature (Fast) or Configure Chamber Heater

### Parameters

- **Pnnn** (RRF 2.03 and later only) Chamber heater slot, default 0
- **Hnnn** Heater number. In RRF 3.7 and later this may be a colon-separated list of heater numbers (e.g. H3:4), and all heaters in the slot are controlled together
- **Snnn** Active/Target temperature
- **Rnnn** Standby temperature

### Order dependency

In RRF3 an M141 command with H parameter (other than H-1) must come after the M950 command that creates that heater, and before any M143 command that sets a temperature limit for that heater.

### Examples

\

``` cblock
M141 S30
M141 H3
M141 P1 H4
```

The first example sets the temperature of the chamber to 30<sup>o</sup>C and returns control to the host immediately (*i.e.* before that temperature has been reached by the chamber).\
The second example specifies that chamber heater 0 (the default if no P parameter is given) uses heater 3.\
The third example specifies that chamber heater 1 uses heater 4.

### Notes

- M141 commands with H parameters would normally be used only in the config.g file.
- In RRF 3.7 and later, a chamber heater has its own default heater model with a dead time of 30 seconds, and its default temperature limit is 100C. In earlier versions a chamber heater uses the same defaults as a bed heater, with a temperature limit of 125C.
- See <a href="/User_manual/RepRapFirmware/RepRapFirmware_overview#firmware-configuration-limits" class="is-internal-link is-valid-page">Firmware configuration limits</a> for the number of chamber heaters each Duet board and firmware version supports.

## M143: Maximum heater temperature

M143 in RRF 3.01 and later

M143 in RRF 3.0 and earlier

##### Parameters

- **H** Heater number to monitor (default 1 which is normally the first hot end)
- **S** Maximum permitted temperature
- **P** Heater monitor number, default 0
- **T** Sensor number used to monitor the heater. It defaults to the sensor that controls the heater (as was specified in the M308 command when the heater was created).
- **A** Action to trigger (0: Generate heater fault \[default\] 1: Switch off permanently 2: Switch off temporarily 3: Shut down the printer)<sup>1</sup>
- **C** Condition for temperature event (0: Temperature too high \[default\] 1: Temperature too low, -1: Monitor is disabled)

Each heater supports a certain number (3 in most builds of RRF) of monitors for that heater. The P parameter allows you to choose which monitor to configure.

By default, monitor 0 is set up to generate a heater fault if a temperature limit is exceeded according to the sensor that controls the heater, and monitors 1 and 2 are disabled.

##### Examples

\

``` cblock
M143 H1 P0 S275 A2 ; switch off heater 1 temporarily if it exceeds 275°C
M143 H1 P1 S285 A0 ; raise a heater fault if it exceeds 285C
```

##### Parameters

- **H** Heater number to turn off if an anomaly is detected (default 1 which is normally the first hot end). This must be a real heater.
- **S** Maximum permitted temperature
- **P** Heater protection instance (defaults to H parameter if omitted)<sup>1</sup>
- **X** Heater number whose temperature sensor is used to monitor the heater specified in the H parameter. This can be a virtual heater. It defaults to the value of the H parameter.<sup>1</sup>
- **A** Action to trigger (0: Generate heater fault \[default\] 1: Switch off permanently 2: Switch off temporarily)<sup>1</sup>
- **C** Condition for temperature event (0: Temperature too high \[default\] 1: Temperature too low)<sup>1</sup>

##### Examples

\

``` cblock
M143 S275 ; set the maximum temperature of the hot end to 275°C
M143 H0 S125 ; set the maximum bed temperature to 125C
M143 H1 S275 X103 ; use virtual heater 103 to monitor heater 1
```

You have heater 3 mapped to a chamber heater which is supposed to be temporarily turned off when the temperature in it exceeds 65C. The thermistor for the chamber is set up as a virtual heater on channel 104 and can be viewed on the "Extra" panel on DWC (refer to M305 for further details on how to set this up). To achieve this you can configure an extra heater protection with the following GCode:\
\

``` cblock
M143 P100 H3 X104 A2 C0 S65
```

##### RepRapFirmware 2.x notes

To control heaters via two thermistors, RepRapFirmware allows the configuration of extra heater protection elements whose index starts from 100. On the Duet 2 WiFi and Duet 2 Ethernet there are 8 extra heater protections available (100-107). See also <a href="/User_manual/Reference/Gcodes/M305" class="is-internal-link is-valid-page" target="_blank">M305</a>.

##### Order dependency

If the heater is a bed or chamber heater then the M143 command must come after the M140 or M141 command that declares the heater as a bed or chamber heater.

### Notes

<sup>1</sup> Supported in RepRapFirmware 1.20 and later. Starting from this version RepRapFirmware allows more granular control over the heater subsystem. By default each heater has one heater protection instance assigned to it, which is by default configured to generate a heater fault if the maximum heater temperature is exceeded.

- The default maximum temperature for all heaters was 300°C prior to RepRapFirmware version 1.13, and 262°C from 1.13. At RepRapFirmware 1.17 the default maximum temperatures were 262C for extruders and 125C for the bed. In RRF 3.01 and later the default maximum temperature is 285C for tool heaters and 125C for bed heaters. Chamber heaters use 100C in RRF 3.7 and later and 125C in earlier versions. When the temperature of the heater exceeds this value a heater error will be triggered.
- With A0 set on RepRapFirmware 1.26.1, PS_ON is triggered after the fault has existed for the duration defined by the S parameter set in M570.

## M144: Bed Standby

### Parameters

- **Pnnn** Bed heater slot (supported in RepRapFirmware 1.20 and later)
- **Sn** 0 = put bed heater on standby (default), 1 = make bed heater active

### Examples

\

``` cblock
M144
```

Switch the bed to its standby temperature. M144 S1 will set it back to its active temperature.

## M150: Set LED colours

RRF 3.5 and later

RRF 3.4 and earlier

##### Parameters

- **Rnnn** Red component, 0-255
- **Unnn** Green component, 0-255
- **Bnnn** Blue component, 0-255
- **Wnnn** White component, 0-255 (Only for RGBW NeoPixel)
- **Pnnn** Brightness, 0-255
- **Ynn** Brightness, 0-31 (alternative to P 0-255)
- **Snnn** Number of individual LEDs to set to these colours, default 1
- **Fn** Following command action. F0 (default) means this is the last command for the LED strip, so the next M150 command starts at the beginning of the strip. F1 means further M150 commands for the remainder of the strip follow this one.
- **En** LED strip number, default 0. See <a href="/User_manual/Reference/Gcodes/M950" class="is-internal-link is-valid-page">M950</a> for defining the LED strip number, pin and LED type.

##### Examples

\

``` cblock
M950 E0 C"led" T1 Q3000000   ; create an RGB NeoPixel LED strip on the LED port and set SPI frequency to 3MHz

M150 E0 R255 P128 S20 F1     ; set first 20 LEDs to red, half brightness, more commands for the strip follow
M150 E0 U255 B255 P255 S20   ; set next 20 LEDs to cyan, full brightness, finished programming strip
```

On the **Fysetc 12864mini display** you can set all three LEDs separately. For display configuration and encoder illumination:

\

``` cblock
M918 P2 E-4 F2000000           ; Fysetc 12864mini
M950 E0 C"io3.out" T1 U3       ; create an RGB NeoPixel LED strip with 3 LEDs on the Duet 3 Mini 5+ 12864_EXP1 header

M150 E0 R0 U0 B255 P255 S1 F1  ; display LED blue
M150 E0 R255 U0 B0 P255 S1 F1  ; left encoder LED red
M150 E0 R0 U255 B0 P255 S1 F0  ; right encoder LED green
```

##### Parameters

- **Rnnn** Red component, 0-255
- **Unnn** Green component, 0-255
- **Bnnn** Blue component, 0-255
- **Wnnn** White component, 0-255 (Only for RGBW NeoPixel, RepRapFirmware 3.3 and later)
- **Pnnn** Brightness, 0-255
- **Ynn** Brightness, 0-31 (alternative to P 0-255)
- **Snnn** Number of individual LEDs to set to these colours, default 1
- **Fn** Following command action. F0 (default) means this is the last command for the LED strip, so the next M150 command starts at the beginning of the strip. F1 means further M150 commands for the remainder of the strip follow this one.
- **Xn** LED type: X0 = DotStar (default prior to RRF 3.2), X1 = RGB NeoPixel (default in RRF 3.2 and later), X2 = bit-banged RGB NeoPixel, X3 = RGBW NeoPixel (from RRF 3.3), X4 = bit-banged RGBW NeoPixel (from RRF3). This parameter is remembered from one call to the next, so it only needs to be given once. Not all boards support all the modes. On the Duet 3 Mini, X1 and X3 select the NeoPixel output on the main board, while X2 and X4 address the RGB LEDs on some 12864 displays.
- **Qnnn** (optional) Use specified SPI frequency (in Hz) instead of the default frequency. This parameter is not normally needed, and is only processed if the X parameter is also present. When using NeoPixels, only frequencies in the range 2.4 to 4MHz will work.

##### Examples

\

``` cblock
M150 X1 Q3000000          ; set LED type to NeoPixel and set SPI frequency to 3MHz
M150 R255 P128 S20 F1     ; set first 20 LEDs to red, half brightness, more commands for the strip follow
M150 U255 B255 P255 S20   ; set next 20 LEDs to cyan, full brightness, finished programming strip
```

On the **Fysetc 12864mini display** you can set all three LEDs separately. For display configuration and encoder illumination:

\

``` cblock
M918 P2 E-4 F2000000           ; Fysetc 12864mini

M150 X2 R255 U0 B0 P255 S1 F1  ; display LED
M150 X2 R0 U255 B0 P255 S1 F1  ; left encoder LED
M150 X2 R0 U255 B0 P255 S1 F0  ; right encoder LED
```

### Usage

- LED strips are updated by one or more M150 commands.
- The specified RGB(WPY) values will be sent to the number of LEDs in the LED strip as specified by the S parameter.
- Setting an LED strip to one colour only requires a single M150 command. Make the S parameter equal to or a little longer than the number of LEDs in the strip, with the command containing F0 (or omit as F0 is the default).
- Setting different colours along an LED string requires multiple M150 commands, and the LEDs will be set once the final command is sent. Each previous M150 command should set the F parameter to F1, with the last M150 command setting it to F0 (or omit as F0 is the default). Each M150 command before the final F0 will set the next number of LEDs, defined by the S parameter, to the RGB(WPY) values specified in that M150 command.
- When a new M150 command, or set of M150 commands, is sent, the new RGB(WPY) values overwrite the existing ones, from the beginning of the strip. Only as many LEDs as the M150 commands specify get changed, leaving any LEDs further along the strip with their prior values.

\

``` cblock
; RRF 3.5 example
M150 E0 R255 U0 B0 P255 S10 F1  ; Sets first 10 LEDs to red
M150 E0 R0 U255 B0 P255 S10 F1  ; Sets next 10 LEDs to green
M150 E0 R0 U0 B255 P255 S10 F0  ; Sets next 10 LEDs to blue, and sends to LED strip
```

### Notes

- Regarding which pins to connect LED strips to:
  - M150 is supported on Duet 3 boards from RRF v3, using the dedicated output connector for DotStar and/or NeoPixel LEDs. It is supported on Duet 2 WiFi/Ethernet mainboards from RRF v3.3, using pin 5 on the CONN_LCD connector.
  - In RRF 3.5 and later, NeoPixel LED strips can also be controlled by any pin that can be used as a low voltage digital output, on mainboards or expansion boards; for example an IO_OUT port on a Duet 3 series board.
  - However, when using an output other than the dedicated LED output on Duet 3 boards, in order to meet the precise timing requirement of NeoPixel LEDs, RRF waits for all motion to stop and then disables interrupts while sending the LED data. During this time input data from UARTs may be lost, especially if there are a lot of LEDs to update. Therefore you should use the dedicated LED port if available.
  - While LEDs can be connected to Duet 2 mainboards, no pin (including pin 5 on CONN_LCD) can generate the timing in hardware, and motion will stop while the LEDs are updated.
  - In summary, if a NeoPixel LED strip is assigned to a pin that cannot generate the WS2812 LED timing in hardware, then motion will be suspended while the LED strip is being written.
- Caution: in early firmware versions, if the S parameter is omitted then as many LEDs as can be set in a single chunk will be addressed, which depends on the board (e.g. 60 RGBW NeoPixels on Duet2). We recommend users always explicitly set the number of LEDs to address with the S parameter, rather than rely on this behaviour as the number of LEDs addressed in a single chunk may change in the future.
- Some NeoPixel/WS2812 versions have the colour order as RGB and others are GRB. Check the datasheet for the LEDs you are using if the Red and Green colours are switched. If this is the case then you will have to set the red with the U parameter and green with the R parameter. In RRF 3.7 and later you can instead use the K parameter of <a href="/User_manual/Reference/Gcodes/M950" class="is-internal-link is-valid-page">M950</a> to set the colour order of a NeoPixel LED strip.

See also <a href="/User_manual/Connecting_hardware/IO_Neopixel_DotStar" class="is-internal-link is-valid-page">NeoPixel and DotStar LEDs</a> and <a href="/User_manual/Connecting_hardware/Display_12864" class="is-internal-link is-valid-page">Connecting 12864 or other displays</a>.

## M190: Wait for bed temperature to reach target temp

### Parameters

- **Snnn** minimum target temperature, waits while heating
- **Pnnn** Bed heater slot (supported in RepRapFirmware 1.20 and later)
- **Rnnn** accurate target temperature, waits while heating and cooling

### Examples

\

``` cblock
M190 S60
```

Set the temperature of the bed to 60C and wait for the temperature to be reached.

*Note: M190 will not wait for temperatures below 40C because in many cases they may never be reached due to ambient temps. So if you want to wait for a bed to cool, use 41C or higher.*

## M191: Wait for chamber temperature to reach target temp

### Parameters

- **Snnn** minimum target temperature, waits while heating
- **Rnnn** accurate target temperature, waits while heating and cooling
- **Pnnn** Chamber slot. This defaults to 0 and the maximum is dependent on the board type. (Supported in RepRapFirmware 1.20 and later)

### Examples

\

``` cblock
M191 S60
```

Set the temperature of the build chamber to 60C and wait for the temperature to be reached.

## M200: Volumetric extrusion

*Supported in RRF 1.19 and later*

### Parameters

- **Daaa:bbb:ccc...** Sets filament diameter to aaa for extruder 0, bbb for extruder 1 and so on. If any of aaa, bbb etc. are zero then volumetric extrusion is disabled for that extruder.
- **Daaa** Sets filament diameter (or disables volumetric extrusion) for all extruders
- **S\[bool\]** Enable or disable volumetric extrusion for this input channel (RepRapFirmware 3.5 and later)

### Examples

\

``` cblock
M200 D0             ; disable volumetric extrusion on all extruders
M200 S0             ; disable volumetric extrusion for this input channel (RRF 3.5 and later)
M200 D1.75          ; set all extruder filament diameters to 1.75mm
M200 D1.75:3.0:1.75 ; set extruder 0 to 1.75mm, extruder 1 to 3.0mm and all remaining extruders to 1.75mm
```

### Description

Volumetric extrusion is an option you can set in some slicers whereby all extrusion amounts are specified in mm<sup>3</sup> (cubic millimetres) of filament instead of mm of filament. This makes the GCode independent of the filament diameter, potentially allowing the same GCode to run on different printers. The purpose of the M200 command is to inform the firmware that the GCode input files have been sliced for volumetric extrusion, and to provide the filament diameter so that the firmware can adjust the requested extrusion amount accordingly.

### Notes

- Sending M200 without parameters reports the current volumetric extrusion state and (where appropriate) filament diameter for each extruder.
- To set filament diameter without enabling volumetric extrusion, use M404.
- Note that if you use slicer-commanded retraction, the retraction amounts must be specified in mm<sup>3</sup> too. If instead you use firmware retraction, then the firmware retraction amounts specified using the M207 command are still interpreted as mm.
- RRF maintains a flag for the volumetric extrusion state. As such, the following is true:
  - Each input channel (SD card, USB, http, telnet etc.) has its own flag for the volumetric extrusion state.
  - At the end of running config.g at startup, the flag state is copied to all input channels. If no volumetric extrusion is specified in config.g, the default (disabled) is used.
  - The flag state is saved when a macro starts and is restored when a macro ends.

## M201: Set max acceleration

### Parameters

- **Xnnn** Acceleration for X axis
- **Ynnn** Acceleration for Y axis
- **Znnn** Acceleration for Z axis
- **Unnn** Acceleration for U axis
- **Vnnn** Acceleration for V axis
- **Wnnn** Acceleration for W axis
- **Ennn:nnn...** Acceleration for extruder drives
- **Tn.nn** Acceleration time in seconds for third-order motion control, default 0 (Duet 3 MB6HC only, firmware 3.7 and later)

### Order dependency

If this command refers to any axes other than X, Y and Z then it must be later in config.g than the M584 command that creates those additional axes.

### Examples

\

``` cblock
M201 X1000 Y1000 Z100 E2000
```

### Notes

Sets the acceleration that axes can do in mm/second^2 for print moves. For consistency with the rest of GCode movement this should be in mm/(minute^2), but that gives really silly numbers and one can get lost in all the zeros. So for this we use seconds.

To calculate the maximum acceleration values for an axis, an online <a href="https://wilriker.github.io/maximum-acceleration-calculator" class="is-external-link" target="_blank" rel="noreferrer">Maximum Acceleration Calculator</a> can be used.

RepRapFirmware does not support individual motor settings where an axis has multiple motors connected to different stepper drivers. The first parameter specified will be used for all motors on the axis. You should use identical motors on any axis that has more than one motor to avoid unexpected behaviour. However, each extruder may have a different setting.

Example: If you have two motors on your Z axis, physically connected to Z and E0 stepper drivers, configured with M584 Z2:3, set M201 Z100, not M201 Z100:100.

In RepRapFirmware 3.7 and later on the Duet 3 MB6HC, the T parameter (acceleration time) specifies the time in seconds to go from zero to maximum acceleration and enables <a href="/User_manual/RepRapFirmware/Third_order_motion" class="is-internal-link is-valid-page">third-order motion control</a>. The jerk (maximum rate of change of acceleration) for each axis or extruder is computed as the maximum acceleration for that axis or extruder divided by this acceleration time. If the acceleration time is zero (the default) then second-order motion is used. If it is nonzero but not all axes and extruders with local drivers use <a href="/User_manual/Tuning/Phase_stepping" class="is-internal-link is-valid-page">phase stepping</a> then second-order motion is used and a warning is generated. Third-order motion is not applied to drivers on CAN-connected expansion boards, which receive second-order approximations of the moves, so a warning is generated if any axis or extruder uses such a driver. On boards other than the MB6HC the T parameter is not supported and generates a warning.

## M201.1: Set acceleration for special move types

*Supported in RRF 3.4 and later*

### Parameters

- **Xnnn** Acceleration for X axis in units/s2
- **Ynnn** Acceleration for Y axis in units/s2
- **Znnn** Acceleration for Z axis in units/s2
- **Ennn:nnn...** Acceleration for the extruders in units/s2

### Examples

\

``` cblock
M201.1 X500 Y500 Z20 E500:500
```

### Description

Sets the acceleration that axes should use for special types of move that should be done using (normally) reduced acceleration.

### Notes

- These values are used for probing moves (because some types of Z probe can be triggered by high acceleration at the start of the move) and for moves that involve stall detection endstops (because high acceleration can bring the motor close to stalling).
- If a single E value is provided, that value is applied to all extruders. The values must be provided in mm/sec<sup>2</sup> even if G20 has been used to set units to inches.
- M201.1 without parameters reports the current settings.
- In RepRapFirmware 3.4.x the special acceleration value was not applied to extruders when stall detection was used to feed filament until it reaches the hot end using a G1 H1 E move. This was corrected in RRF 3.5 and later.

## M203: Set maximum feedrate

### Parameters

- **Xnnn** Maximum feedrate for X axis
- **Ynnn** Maximum feedrate for Y axis
- **Znnn** Maximum feedrate for Z axis
- **Unnn** Maximum feedrate for U axis
- **Vnnn** Maximum feedrate for V axis
- **Wnnn** Maximum feedrate for W axis
- **Ennn:nnn...** Maximum feedrates for extruder drives
- **Sn** Optional, S1 changes units to mm/sec, S0 (or any other S value) mm/min (default)
- **Innn** Minimum overall movement speed (firmware 2.03 and later), default 30mm/min

### Order dependency

If this command refers to any axes other than X, Y and Z then it must be later in config.g than the M584 command that creates those additional axes.

### Examples

\

``` cblock
M203 X6000 Y6000 Z300 E10000
```

\

``` cblock
M203 Z10 S1 ;mm/s 
M203 X6000 Y6000 ;mm/min
```

### Notes

- Sets the maximum feedrates that your machine can do in mm/min (or mm/s if the optional S1 parameter is used)

- RepRapFirmware does not support individual motor settings where an axis has multiple motors connected to different stepper drivers. The first parameter specified will be used for all motors on the axis. You should use identical motors on any axis that has more than one motor to avoid unexpected behaviour.\
  Example: If you have two motors on your Z axis, physically connected to Z and E0 stepper drivers, configured with M584 Z2:3, set M203 Z300, not M203 Z300,300

- RepRapFirmware has a default minimum movement speed of 0.5mm/sec, or 30mm/minute. GCode commands sent with a slower feedrate than this (e.g. drilling) will automatically run at this speed.\
  In firmware 2.03 and later this can be changed using the I ('i') parameter of the <a href="/User_manual/Reference/Gcodes/M203" class="is-internal-link is-valid-page">M203</a> command. For example, for a 10mm/minute minimum speed, send:\
  \

  ``` cblock
  M203 I10 ; set minimum speed to 10mm/min 
  ```

- RRF also has an 'Absolute Minimum Feedrate' of 0.001mm/sec or 0.06mm/minute (0.01mm/sec or 0.6mm/minute in RRF 3.6.1 and earlier). Setting M203 I0 will use this as the minimum feedrate. If you need even lower feedrates, e.g. for micromachining, we recommend scaling (see <a href="https://forum.duet3d.com/topic/31858/duet2-wifi-generating-polygons-instead-of-circles" class="is-external-link" target="_blank" rel="noreferrer">Duet3D forum thread here for example</a>).

## M204: Set printing and travel accelerations

### Parameters

- **Pnnn** Acceleration for printing moves
- **Tnnn** Acceleration for travel moves
- **Snnn** Set acceleration for both travel and printing moves (deprecated)

### Examples

\

``` cblock
M204 P500 T2000
```

### Notes

- M204 sets travel and printing acceleration limits for the current motion system. They stay in effect until another M204 command changes them or the firmware is reset.
- Use M201 to set per-axis accelerations and extruder accelerations. RepRapFirmware applies the M204 accelerations to the move as a whole, and also applies the limits set by M201 to each axis and extruder.
- RepRapFirmware applies M204 accelerations to the X and Y axes of the current tool. This includes active tools that map X/Y to additional axes (e.g. U/V). If additional axes are directly commanded (e.g. G1 commands to U/V axes) when the tool that maps these to X/Y is not selected, or the selected tool does not map X/Y to the other axes, then M204 limits will not be applied.
- Values are in mm/s².
- This command is supported by firmware version 1.18 and later.

## M205: Set max instantaneous speed change in mm/sec

- **Xnnn** X axis max instantaneous speed change in mm/sec
- **Ynnn** Y axis max instantaneous speed change in mm/sec
- **Znnn** Z axis max instantaneous speed change in mm/sec
- **Unnn, Vnnn, Wnnn etc.** U, V, W axis max instantaneous speed change in mm/sec
- **Ennn:nnn...** Extruder max instantaneous speed change in mm/sec

### Order dependency

If this command refers to any axes other than X, Y and Z then it must be later in config.g than the M584 command that creates those additional axes.

### Notes

- This command is provided as an alternative to <a href="/User_manual/Reference/Gcodes/M566" class="is-internal-link is-valid-page" target="_blank">M566</a> for compatibility with Marlin. In M566 the units are mm/min as with all other speeds. In M205 they are in mm/sec.
- In RRF 3.6.0 and later, jerk limits set using M566 (or the default jerk limits if M566 has never been used) can no longer be exceeded by a subsequent M205 command. In config.g you should use M566 to set the maximum jerk values that the machine can use reliably. You may also set default values using M205 if you want these to be lower. In previous firmware versions, M566 and M205 both adjusted a single set of jerk limits. In this release, RRF maintains separate machine jerk limits and jerk limits for the current job. M566 sets both jerk limits, whereas M205 sets only the jerk limits for the current job. The current job jerk limits are constrained to be no higher than the machine jerk limits. This allows slicers to use M205 to change the allowed jerk without exceeding machine limits.
- In RRF 3.6.0 and later, M205 jerk settings are now included in the resurrect.g file.

## M206: Offset axes

*This command is deprecated. Use G10 L2 P1 instead.*

### Parameters

- **Xnnn** X axis offset
- **Ynnn** Y axis offset
- **Znnn** Z axis offset
- **Unnn** U axis offset
- **Vnnn** V axis offset
- **Wnnn** W axis offset

### Order dependency

If this command refers to any axes other than X, Y and Z then it must be later in config.g than the M584 command that creates those additional axes.

### Examples

\

``` cblock
M206 X10.0 Y10.0 Z-0.4
```

The values specified will be subtracted from the coordinates given in G0, G1 and related commands. In firmware builds that support workplace coordinates, this command is equivalent to G10 L2 for the current workplace (P1 unless G55 to G59.3 is in use) with the X, Y, Z... parameters negated.

## M207: Set retract length

### Parameters

- **Pn** Tool number (optional, supported in RRF 3.01 and later only)
- **Snnn** positive length to retract and un-retract, in mm
- **Rnnn** positive or negative additional length to un-retract, in mm, default zero
- **Fnnn** retraction feedrate, in mm/min
- **Tnnn** feedrate for un-retraction if different from retraction, mm/min (RepRapFirmware 1.16 and later only)
- **Znnn** additional zlift/hop

### Order dependency

The M207 command must come later in config.g than the <a href="/User_manual/Reference/Gcodes/M563" class="is-internal-link is-valid-page" target="_blank">M563</a> command that creates the tool to which it relates.

### Examples

\

``` cblock
M207 S4.0 F2400 Z0.075
```

Sets the retract length used by the G10 and G11 firmware retraction and reprime commands. In RRF 3.01 and later, if a P parameter is provided then only the retraction parameters for the specified tool will be set. In other cases, the new retraction parameters will apply to all tools.

## M208: Set axis max travel

### Parameters

- **Snnn** 0 = set axis maximum (default), 1 = set axis minimum
- **Xnnn** X axis limit
- **Ynnn** Y axis limit
- **Znnn** Z axis limit
- **Unnn, Vnnn, Wnnn etc.** U, V, W axis limit

Alternative (from RepRapFirmware 2.02/1.23)

- **Xaaa:bbb** X axis minimum and maximum limit
- **Yaaa:bbb** Y axis minimum and maximum limit
- **Zaaa:bbb** Z axis minimum and maximum limit
- **Uaaa:bbb, Vaaa:bbb, Waaa:bbb etc.** U, V, W axis minimum and maximum limit

### Order dependency

If this command refers to any axes other than X, Y and Z then it must be later in config.g than the M584 command that creates those additional axes.

### Examples

\

``` cblock
M208 X200 Y200 Z90 ; set axis maxima
M208 X-5 Y0 Z0 S1 ; set axis minima
M208 X-5:200 Y0:200 Z0:90 ; set axis minima and maxima
```

### Notes

- The values specified set the software limits for axis travel in the specified direction. The axis limits you set are also the positions assumed when an endstop is triggered.
- The min/max axis positions are +/- (2^31 - 1) microsteps. Position accuracy will start to suffer when the positions are outside approx. +/- 2^24 microsteps, because it is held and calculated as a 32-bit float. See also this note on <a href="/User_manual/Reference/Gcodes#maximum-length-of-moves" class="is-internal-link is-valid-page">maximum length of moves</a> in the G1 GCode entry.
- The M208 minimum Z value applies to deltas. The M208 XY min/max and Z max values don't.
- M208 axis limits for any axis whose values were found by probing or endstops will be saved to config-override.g using `M500`. Applies to Z max for LinearDelta and RotaryDelta if auto calibration was used, and to any axis limits probed using G1 H3 (or G1 S3 in RRF 2.x and earlier) moves.
- In RRF 3.7 and later, when the machine is in FDM mode, a G0 or G1 command without an H parameter that commands an absolute move to a position outside the axis limits is rejected with an error, as it already was in Laser and CNC mode. Earlier versions limited such a move to the axis limits without a warning. A relative move is still limited to the axis limits unless `M564 R0` is used.

## M220: Set speed factor override percentage

### Parameters

- **Snnn** Speed factor override percentage (1..100 or higher)

### Examples

\

``` cblock
M220 S80
```

Sets the speed factor override percentage.

## M221: Set extrude factor override percentage

### Parameters

- **Snnn** Extrude factor override percentage (1..100 or higher), default 100%
- **Dnnn** Extruder drive number (RepRapFirmware only). If D is not given, the extrusion factor is set for all extruders of the current tool

### Examples

\

``` cblock
M221 S70
M221 S95 D1
```

Sets extrude factor override percentage. In the case of RepRapFirmware, sets the extrusion factor percentage for the specified extruder drive only.

In RRF 3.7 and later, when M221 is sent from a source other than the job file being printed (for example the web interface, PanelDue or USB), the new extrusion factor is also applied to moves that are already in the movement queue but not yet committed. To make the change take effect sooner, enable segmentation with M669 S10 (100ms segments) or M669 S20 (50ms segments). An M221 command in the job file, or in a macro that the job file runs, applies only to the moves that follow it.

## M226: Synchronous Pause

### Parameters

- **P0** Pause without running sys/pause.g

### Examples

\

``` cblock
M226
```

### Description

Initiates a pause in the same way as if the pause button is pressed, except that execution of all prior GCode commands in the same input stream is completed first. Then the SD card input stream is paused and file sys/pause.g is run.

### Notes

- Use M226 when a pause is required in the GCode file being printed, for example to pause after a particular layer has completed. It waits until all the moves in the queue have been completed.
- Use <a href="/User_manual/Reference/Gcodes/M600" class="is-internal-link is-valid-page">M600</a> when a pause is required to change filament in the GCode file being printed.
- Use <a href="/User_manual/Reference/Gcodes/M25" class="is-internal-link is-valid-page">M25</a> when a pause is required from a different source of GCodes (such as the web interface console, PanelDue or a Macro).

## M260: i2c Send and/or request Data

Send and/or receive data over the I2C bus. Supported in RepRapFirmware 1.21 and later.

On Duet 3 main boards, M260 and M261 are supported in RRF 3.7.0 and later on the Duet 3 Mini 5+ version 1.01 and later, and on the Duet 3 MB6HC and MB6XD version 1.02 and later. Connect the I2C device to the IO2 port, with SDA to the io2.out pin and SCL to the io2.in pin, and fit the IO2 input bypass jumper. Only 3.3V I2C devices may be connected. The first M260 or M261 command reserves the io2.in and io2.out pins for I2C until the next restart, and reports an error if either pin is already in use.

### Parameters

- **Ann** I2C address
- **Rnn** Number of bytes to receive (optional) - firmware 2.02 and later only
- **Bnn:nn:nn...** Bytes to send (optional in firmware 2.02 and later)
- **S"ascii data"** data to send (alternative to B parameter). Each character is converted to the corresponding ASCII value. Ignored if **B** parameter is present.
- **V"name"** (optional, from RRF 3.6.0) name of a new variable to receive data into. If this parameter is not present then the data read is output to the console.

### Examples

\

``` cblock
M260 A5 B65                   ; send 'A' to address 5 now
M260 A"x7F" B65               ; send 'A' to address 7F (hex)
M260 A0 B82:101:112:82:97:112 ; send 'RepRap' to address 0
M260 A"x71" B19 R2            ; send 19 to address 71 (hex) and read 2 bytes back
M260 A5 R2                    ; read 2 bytes of data from address 5
M260 A5 S"Hello world"        ; send "Hello world" to address 5
```

Hex addresses are only supported in firmware 2.02 and later.

One M260 command can send and receive at most 34 bytes in total. If R requests more bytes than this allows, fewer bytes are read. The S string must be shorter than 34 characters.

## M260.1: Modbus write registers or coils

*Supported from firmware version 3.6*

Write data to a Modbus slave device using standard Modbus protocol. If the device you wish to communicate with does not use the standard Modbus-RTU command set then you may be able to communicate with it using M260.4 instead.

### Parameters

- **Pnn** Serial port to send/receive through, numbered as in M575 (RRF 3.7 and later: 2 = first aux port, 3 = second aux port; RRF3.6.x and earlier: 1 = first aux port, 2 = second aux port).
- **Ann** Modbus slave device address
- **Fn** (optional) Modbus function code, must be one of: 5 (Write Single Coil), 6 (Write Single Register), 15 (Write Multiple Coils), 16 (Write Multiple Registers, default)
- **Rnn** First Modbus coil or register number to write to
- **Bnn:nn:nn...** One value per coil or register to write. If writing registers, each value is a 16-bit word to write. If writing coils, each value is zero to set coil off, nonzero to set coil on.
- **S"ascii data"** data to send (alternative to B parameter). Each character is converted to the corresponding ASCII value. Ignored if **B** parameter is present.

### Order dependency

The port used by the P parameter must already have been set to Device mode using <a href="/User_manual/Reference/Gcodes/M575" class="is-internal-link is-valid-page">M575</a>.

### Examples

\

``` cblock
;RRF 3.7 and later (use P1 for the first aux port in RRF 3.6)
M260.1 P2 A5 R10 B956               ; write 956 to register 10 of the device at address 5
M260.1 P2 A8 R20 B123:456           ; write 123 to register 20 and 456 to register 21 of the device at address 8
```

## M260.2: UART write

*Supported from firmware version 3.6*

Write data to a generic UART device.

### Parameters

- **Pnn** Serial port to send/receive through, numbered as in M575 (RRF 3.7 and later: 2 = first aux port, 3 = second aux port; RRF3.6.x and earlier: 1 = first aux port, 2 = second aux port).
- **Bnn:nn:nn...** Array of data to send to the UART. Each element is 1 byte. If a value is greater than 0xFF (255) then it will be truncated to the lowest byte.
- **S"ascii data"** data to send (alternative to B parameter). Each character is converted to the corresponding ASCII value. Ignored if **B** parameter is present.

### Order dependency

The port used by the P parameter must already have been set to Device mode using <a href="/User_manual/Reference/Gcodes/M575" class="is-internal-link is-valid-page">M575</a>.

### Examples

\

``` cblock
;RRF 3.7 and later (use P1 for the first aux port in RRF 3.6)
M260.2 P2 B20                                         ; write 20 to UART
M260.2 P2 B72:101:108:108:111:32:119:111:114:108:100  ; write "Hello world" (when converted to ASCII)
M260.2 P2 B{0x02, 0x30, 0x03}                         ; writing data as hex
M260.2 P2 B{0xFF01, 257}                              ; write 0x01:0x01 to UART as data is truncated to 1 byte
M260.2 P2 S"Hello world"                              ; write "Hello world" to UART
```

## M260.3: Write to Nordson Ultimus V

*Supported on Duet 3 boards from firmware version 3.6*

Write data to a Nordson Ultimus V via UART. See the <a href="https://www.manualslib.com/manual/2917329/Nordson-Ultimus-V.html?page=46#manual" class="is-external-link" target="_blank" rel="noreferrer">Nordson Ultimus V manual here</a>

- First the `ENQ` `ACK` handshake is completed.
- `STX`, number of bytes, the checksum, and `ETX` are automatically added to the data provided to create the full message.
- Reads the success or failure message from the device.
- Completes the transaction with `EOT`

### Parameters

- **Pnn** Serial port to send/receive through, numbered as in M575 (RRF 3.7 and later: 2 = first aux port, 3 = second aux port; RRF3.6.x and earlier: 1 = first aux port, 2 = second aux port).
- **Bnn:nn:nn...** Array of data to send to the UART. Each element is 1 byte. If a value is greater than 0xFF (255) then it will be truncated to the lowest byte.
- **S"ascii data"** data to send (alternative to B parameter). Each character is converted to the corresponding ASCII value. Ignored if **B** parameter is present.

### Order dependency

The port used by the P parameter must already have been set to Device mode using <a href="/User_manual/Reference/Gcodes/M575" class="is-internal-link is-valid-page">M575</a>.

### Examples

\

``` cblock
;RRF 3.7 and later (use P1 for the first aux port in RRF 3.6)
M260.3 P2 B{0x50, 0x53, 0x20, 0x20, 0x30, 0x35, 0x30, 0x30}  ; complete handshake then send "{STX}08PS  0500F0{ETX}"
M260.3 P2 S"PS  0500"                                        ; complete handshake then send "{STX}08PS  0500F0{ETX}"
```

## M260.4: Raw Modbus transaction

*Supported from firmware version 3.6*

Perform a non-standard transaction with a Modbus slave device. The request and response must both start with the slave address and end with two CRC-16 bytes, but the data between them need not conform to the Modbus-RTU specification. RepRapFirmware prepends the slave address to the data and appends the CRC when sending. After receiving the specified number of bytes, RepRapFirmware checks that the received slave address and CRC are correct and removes them from the returned data. It is up to the user to check the other values in the response.

### Parameters

- **Pnn** Serial port to send/receive through, numbered as in M575 (RRF 3.7 and later: 2 = first aux port, 3 = second aux port; RRF3.6.x and earlier: 1 = first aux port, 2 = second aux port).
- **Ann** Modbus slave device address
- **Rnn** Number of bytes to receive excluding the slave address and the CRC
- **Bnn:nn:nn...** Values to send excluding the slave address and the CRC
- **S"ascii data"** data to send (alternative to B parameter). Each character is converted to the corresponding ASCII value. Ignored if **B** parameter is present.
- **V"name"** (optional) name of a new variable to receive data into. If this parameter is not present then the data read is output to the console.

### Order dependency

The port used by the P parameter must already have been set to Device mode using <a href="/User_manual/Reference/Gcodes/M575" class="is-internal-link is-valid-page">M575</a>.

### Examples

\

``` cblock
;RRF 3.7 and later (use P1 for the first aux port in RRF 3.6)
M260.4 P2 A1 B{0x06, 0x00, 0x01, 0x12, 0x34} R5 ; send data as hex
```

## M261: i2c Request Data

Deprecated in RRF 2.02 and later. Use M260 instead.

### Parameters

- **Ann** I2C address
- **Bnn** How many bytes to request
- **V"name"** (optional, from RRF 3.6.0) name of a new variable to receive data into. If this parameter is not present then the data read is output to the console.

### Examples

\

``` cblock
M261 A99 B5 ; Request 5 bytes from Address 99
```

## M261.1: Modbus read registers, coils or inputs

*Supported from firmware version 3.6*

Request data (synchronously) from a Modbus slave device.

### Parameters

- **Pnn** Port to send/receive through, numbered as in M575 (RRF 3.7 and later: 2 = first aux port, 3 = second aux port; RRF3.6.x and earlier: 1 = first aux port, 2 = second aux port).
- **Ann** Modbus device address
- **Rnn** Register number to start from
- **Bnn** How many registers, coils or inputs to request
- **Fn** (optional) Modbus function code, must be one of: 1 (Read Coils), 2 (Read Discrete Inputs), 3 (Read Holding Registers), 4 (Read Input Registers, default)
- **V"name"** (optional) name of a new variable to receive data into. If this parameter is not present then the data read is output to the console.

### Order dependency

The port used by the P parameter must already have been set to Device mode using <a href="/User_manual/Reference/Gcodes/M575" class="is-internal-link is-valid-page">M575</a>.

### Examples

\

``` cblock
;RRF 3.7 and later (use P1 for the first aux port in RRF 3.6)
M261.1 P2 A80 R10 B2 V"modbusData" ; (RepRapFirmware) Read registers 10 and 11 from Modbus station 80 via the first aux port and store the result in var.modbusData
```

## M261.2: UART read

*Supported from firmware version 3.6*

Request data (synchronously) from a UART device.

### Parameters

- **Pnn** Port to send/receive through, numbered as in M575 (RRF 3.7 and later: 2 = first aux port, 3 = second aux port; RRF3.6.x and earlier: 1 = first aux port, 2 = second aux port).
- **Bnn** How many bytes to read. B0 means discard any data in the receive buffer of the selected port.
- **V"name"** (optional) name of a new variable to receive data into. If this parameter is not present then the data read is output to the console.

### Order dependency

The port used by the P parameter must already have been set to Device mode using <a href="/User_manual/Reference/Gcodes/M575" class="is-internal-link is-valid-page">M575</a>.

### Examples

\

``` cblock
;RRF 3.7 and later (use P1 for the first aux port in RRF 3.6)
M261.2 P2 B2 V"data"  ; (RepRapFirmware) Read 2 bytes from the first aux port and store the result in var.data
M261.2 P2 B0          ; Discard any data in the receive buffer of the first aux port
```

## M280: Set servo position

RepRapFirmware 3.x

RepRapFirmware 2.x

##### Parameters

- **Pnnn** Servo index
- **Snnn** Angle (see notes) or microseconds

##### Examples

\

``` cblock
M950 S0 C"io4.out"  ; assign GPIO port 0 to io4.out pin (3.3V PWM pin on 6HC/6XD), servo mode
...
M280 P0 S80  ; set 80deg servo position on GPIO port 0
```

##### RRF 3.x notes

- Before you can use M280 you must create a GPIO port using M950. Then in the M280 command, the P parameter is the GPIO port number.
- To invert the output, specify an inverted pin name in M950 when you create the GPIO port.
- See <a href="/User_manual/RepRapFirmware/RepRapFirmware_overview#firmware-configuration-limits" class="is-internal-link is-valid-page">Firmware configuration limits</a> for the number of inputs and outputs each Duet board and firmware version supports.

##### Parameters

- **Pnnn** Servo index
- **Snnn** Angle (see notes) or microseconds
- **I1** Invert polarity (not supported in RRF3)

##### Examples

\

``` cblock
M280 P1 S50    ; set Heater 1 pin to 50deg servo position
M280 P3 I1 S80 ; set Heater 3 pin to 80deg servo position, inverted
```

##### RRF 2.x notes

The optional I1 parameter causes the polarity of the servo pulses to be inverted compared to normal for that output pin. The I parameter is not remembered between M280 commands (unlike the I parameter in M106 commands), so if you need inverted polarity then you must include I1 in every M280 command you send.

The servo index is the same as the pin number for the M42 command.

### Notes

- S values below 544 are treated as angles, and 544 or greater as the pulse width in microseconds. Angles above 180 are treated as 180, and pulse widths above 2400 are treated as 2400. A negative S value sets the pulse width to zero, which stops the servo pulses.
- The relationship between the S parameter and the pulse width output to the port is the same as in other 3D printer firmwares, so that devices such as BLTouch will perform the same way. However, **there is no standard for servos on the relationship between pulse width and servo angle**. Therefore, **for most servos the value of the S parameter does not equal the servo angle**. Almost all servos accept a pulse width range of at least 1us to 2us, which corresponds to an S parameter range of 44.2 to 141.2 degrees. So for many servos, values in the range 44.2 to 141.2 or alternatively 1000 to 2000 will cover the full operating range of the servo.
- See also <a href="/User_manual/Connecting_hardware/Motors_servos" class="is-internal-link is-valid-page" target="_blank">Using hobby servos and DC motors</a>.

## M290: Baby stepping

*Supported in firmware version 1.18 and later.*

### Parameters

- **Snnn** Amount to baby step Z in mm. Positive values raise the head or lower the bed, negative values do the opposite.
- **Znnn** Synonym for S (RepRapFirmware 1.21 and later)
- **X,Y,U...** Amount to babystep other axes (RRF 2.03 and later)
- **Rn** (Optional, RepRapFirmware 1.21 and later) R1 = relative (add to any existing babystep amount, the default), R0 = absolute (set babystepping offset to the specified amount)

### Examples

\

``` cblock
M290 S0.05  ; babystep the head up 0.05mm
M290 R0 S0  ; clear babystepping (RepRapFirmware 1.21 and later only)
```

### Notes

This command tells the printer to apply the specified additional offset to the Z coordinate for all future moves, and to apply the offset to moves that have already been queued if this can be done. Baby stepping is cumulative; for example, after M290 S0.1 followed by M290 S-0.02, an offset of 0.08mm is used.

M290 with no parameters reports the accumulated baby stepping offset. Marlin doesn't track accumulated babysteps.

In relative mode the amount for each axis is limited to 10mm per command (1mm in RRF 3.6.1 and earlier). A relative M290 command is rejected with an error if an axis it mentions has not been homed and must be homed before it can move (see M564 H). An absolute M290 command (R0) is accepted, but RRF moves only the axes that have been homed.

In RepRapFirmware 1.19 and earlier, the babystepping offset is reset to zero when the printer is homed or the bed is probed. In RepRapFirmware 1.21 and later, homing and bed probing don't reset babystepping, but you can reset it explicitly using M290 R0 S0.

## M291: Display message and optionally wait for response

Supported in firmware version 1.19 and later.

### Parameters

- **P"message"** The message to display, which must be enclosed in double quotation marks. If the message itself contains a double quotation mark, use two double quotation marks to represent it. Maximum length \<250 chars. Limited by total GCode length limit of 256 characters.
- **R"message"** Optional title for the message box. Must be enclosed in double quotation marks too. Maximum length 100 characters in RRF 3.5 and later. PanelDue shows only the first 50 characters.
- **Sn** Message box mode (see below), default 1
- **Tn** Timeout in seconds, only used for types 0, 1, and those with a cancel button (type 3 or higher with J1 or J2 parameter; the message box is cancelled upon timeout). The message will be cancelled after this amount of time if the user does not cancel it before then. A zero value means that the message does not time out (it may still be cancelled by the user if it has a Cancel button). For modes 0 and 1 there is a default timeout of 10 seconds if no T parameter is provided. For other modes the default is no timeout.
- **X, Y, Z...** 0 = no special action (default), 1 = display jog buttons alongside the message to allow the user to adjust the head position on the specified axis. Only valid with message box modes S2 and S3.
- **Jn** (RRF 3.5 and later only, optional) If message box mode \>= 4: 0 = no Cancel button (default), 1 = display a Cancel button (job/macro is cancelled immediately when pressed or when it times out); 2 (RRF 3.6.0 and later) = display a Cancel button (result variable is set to -1 when pressed or when timeout is reached). Message box mode 3 always has a Cancel button; in mode 3, J2 (RRF 3.6.0 and later) also makes the Cancel button and the timeout set the result variable to -1 instead of cancelling the job or macro.
- **K{"choice1","choice2",...}** (RRF 3.5 and later only) List of choices, required (and only used) when S=4.
- **Lnnn** (RRF 3.5 and later only, optional) Minimum accepted value (S=5 or S=6), or minimum number of characters (S=7).
- **Hnnn** (RRF 3.5 and later only, optional) Maximum accepted value (S=5 or S=6), or maximum number of characters (S=7).
- **Fnnn** or **F"text"** (RRF 3.5 and later only, optional) default choice number (counting from 0) when S=4, or default value when S\>=5.

### Description

This command provides a more flexible alternative to M117, in particular messages that time out, messages that suspend execution until the user acknowledges them, and messages that allow the user to adjust the height of the print head before acknowledging them.

Messages can be non-blocking, i.e. are for information and/or don't need interaction from the user, or blocking, i.e. require input from the user. Message box mode (S parameter) 0 and 1 are non-blocking; all others are blocking. Allowed message box modes are:

S0: No buttons are displayed (non-blocking)\
S1: Only "Close" is displayed (non-blocking)\
S2: Only "OK" is displayed (blocking, send M292 to resume the execution)\
S3: "OK" and "Cancel" are displayed (blocking, send M292 to resume the execution or M292 P1 to cancel the operation in progress)\
S4: Display a number of choices. The names of the choices are given by the K parameter as an array of strings. The choice selected by the user, as the array index, is available to be used in the <a href="/User_manual/Reference/Gcode_meta_commands#named-constants" class="is-internal-link is-valid-page">"input" constant</a> (blocking, RRF 3.5 and later only)\
S5: Prompt for an integer value. L is the minimum accepted value (default 0), H is the maximum accepted value (default unlimited), and F is the default value. The integer is available to be used in the <a href="/User_manual/Reference/Gcode_meta_commands#named-constants" class="is-internal-link is-valid-page">"input" constant</a> (blocking, RRF 3.5 and later only)\
S6: Prompt for a floating point value. L is the minimum accepted value (default 0.0), H is the maximum accepted value, and F is the default value. The floating point value is available to be used in the <a href="/User_manual/Reference/Gcode_meta_commands#named-constants" class="is-internal-link is-valid-page">"input" constant</a> (blocking, RRF 3.5 and later only)\
S7: Prompt for a string value. L is the minimum number of characters (default 1), H is the maximum number of characters (default 10), and F is the default value. The string is available to be used in the <a href="/User_manual/Reference/Gcode_meta_commands#named-constants" class="is-internal-link is-valid-page">"input" constant</a> (blocking, RRF 3.5 and later only)

### Notes

- The combination S0 T0 is not permitted, because that would generate a message box with no close button and that never times out, which would lock up the user interface.
- Duet Web Control 2.03 and later support HTML messages but those may not be displayed correctly on an attached PanelDue.
- When using Duet 3 with an attached SBC, DSF versions before v3.1.1 support only non-blocking calls. M291 is fully supported in DSF v3.1.1 and later.
- The limit in RRF 3.4 and later is 256 characters in the entire GCode command. In RRF 3.3.x and earlier it is 200 characters, and in RRF 2.x it is 160 characters.
- When M291 is received from USB, Telnet or a serial port, RRF also sends the title and message text back to that channel. In RRF 3.6 and earlier this is done only for the first USB channel, Telnet and the second serial port. In RRF 3.7 and later it is also done for the second USB channel and the first serial port.
- For message box modes 4 and higher, the J parameter specifies whether a Cancel button is provided and what action is taken when that button is pressed or the timeout (see T parameter) expires. J1 causes execution of the entire file stack from which the M291 command was executed to be terminated. J2 (supported in RRF 3.6.0 and later) causes the message box to be cancelled but execution to continue as normal with **result** set to -1 and the value of **input** undefined. Therefore when J2 is used the value of **result** must be tested in the line that follows the M291 command.

### Examples

\

``` cblock
M291 R"Title" P"Message" K{"Yes","No"} S4
if (input == 1)
    echo "No chosen"
```

\

``` cblock
M291 R"Title" P"Request for string" S7 L5 H40 F"default string"
echo {input^" entered by user"}
```

## M292: Acknowledge blocking message

**Caution**: this command is intended to be used by user interfaces only.

### Parameters

- **Pnnn** Whether the current operation shall be cancelled (P=1) or continued (P=0)
- **R{expression}** (RRF 3.5 and later, only present if P=0 and the message box mode was 4 or greater) The returned value. For message box mode 4 this is an integer representing the choice that was selected, counting from 0. For message box modes 5/6/7 this is the integer/float/string value that was entered.
- **Snnn** (RRF 3.5 and later) The sequence number of the message being acknowledged

This command is sent by the user interface when the user acknowledges a message that was displayed because of an M291 command with parameter S=2 or S=3. DWC and PanelDue 3.5 and later also use this command to acknowledge a non-blocking message (M291 command with parameter S=0 or S=1) but in that case the S parameter must match the sequence number of the message being acknowledged. The P parameter is ignored unless M291 was called with S=3, and always ignored by RRF 3.5 and later if the R parameter is present.

In RRF versions prior to 3.5, M292 may only be used to acknowledge blocking message boxes. RRF 3.5 and later allow M292 to be used to cancel non-blocking message boxes too, provided that the correct sequence number is specified.

Supported in firmware version 1.19 and later.

## M300: Play beep sound

### Parameters

- **Snnn** frequency in Hz
- **Pnnn** duration in milliseconds
- **Cnnn** custom buzzer port (only in RRF 3.6 or later, must be PWM-capable)

### Examples

\

``` cblock
M300 S300 P1000
```

### Notes

Plays a beep sound; use it to notify events like the end of printing. If an LCD device is attached to RepRapFirmware, a sound is played via the add-on touch screen control panel. Otherwise, the web interface will play a beep sound.

If you intend to play multiple notes in a row, you will need to insert a G4 delay command between them at least equal to the length of the tone.

Example:\
\

``` cblock
M300 S2000 P200
G4 P200
M300 S2500 P300
G4 P300
```

or

``` cblock
M300 C"io5.out"
```

See also <a href="/User_manual/Tuning/Macros#sounds" class="is-internal-link is-valid-page" target="_blank">Macros, sounds section</a>

## M301: Set PID parameters

*This command is deprecated. Support is discontinued from RepRapFirmware 3.7.*

### Parameters

- **Hnnn** heater number
- **Pnnn** proportional (Kp)
- **Innn** integral (Ki)
- **Dnnn** derivative (Kd)

### Examples

\

``` cblock
M301 H1 ; Report PID values
M301 H1 P20 I0.5 D100 ; Set PID values
```

### Order dependency

- **RRF 3.x**: The M301 command must come later in config.g than the M950 command that created the heater number it refers to.

### Notes

- Sets Proportional (P), Integral (I) and Derivative (D) values for hot end. See also M303
  - H: Is the heater number, default 1.
  - P: Proportional value
  - I: Integral value
  - D: Derivative value
- The P, I and D values must be provided scaled by a factor of 255, for compatibility with older firmwares.
- Note: PID parameters are computed automatically when the M307 command is used to define the heater model, or from the default heater model if no M307 command is provided. You can use M301 to override those computed PID parameters, but this is not recommended because it prevents RepRapFirmware from using different PID parameters depending on the heating phase.
- In RRF 1.19 and earlier, if you used M301 to override the auto tune PID settings, the M301 parameters will be saved to config-override.g using `M500`.

## M302: Allow cold extrudes

### Parameters

- *This command can be used without any additional parameters.*
- **Pnnn** Cold extrude allow state
- **Snnn** Minimum extrusion temperature (RepRapFirmware 2.02 and later)
- **Rnnn** Minimum retraction temperature (RepRapFirmware 2.02 and later)

### Examples

\

``` cblock
M302 ; Report current state
M302 P1 ; Allow cold extrusion
M302 S120 R110 ; Allow extrusion starting from 120°C and retractions already from 110°C
```

### Notes

This tells the printer to only allow movement of the extruder motor above a certain temperature, or if disabled, to allow extruder movement when the hot end is below a safe printing temperature.

The minimum temperatures for extrusion can be set using the Snnn parameter with a default value of 160°C if unset. A minimum retraction temperature can be set with the Rnnn parameter. The default for this is 90°C.

M302 with no parameters will report the current cold extrusion state.

One limitation of M302 is that it requires a heater with a temperature sensor to be configured for the temperature to be monitored. If your system does not have a heater on this tool, you can define the tool in M563 without a heater to disable cold extrusion protection on that tool. Example:\
\

``` cblock
M563 P0 S"Pump" D0 F0
```

Note the lack of an H parameter.

## M303: Run heater tuning

### Parameters

- **Hnnn** heater number (in RRF 3.2 and later, this parameter is optional if the T parameter is given)
- **Pnnn** PWM to use, 0 to 1 (you should normally use 1, i.e. full power), default is the maximum PWM set by M307 S (normally 1)
- **Snnn** target temperature. It must be at least 20C above the ambient temperature and below the temperature limit of the heater.
- **Tnnn** (RRF 3.2 and later, optional) Tool whose primary heater is to be tuned
- **Annn** (RRF 3.2 and later, optional) ambient temperature - use this parameter if you want to tune a heater that has been on and has not cooled down to ambient temperature yet
- **Ynn** (RRF 3.3 and later, optional) Tuning cycle hysteresis, range 1C to 20C, default 5C. When tuning bed heaters that are slow to cool down, tuning will be faster if you use a lower value, provided that there is no noise in the temperature readings.
- **F**nn (RRF 3.3 and later) Fan PWM to use when the print cooling fan is turned on (ignored if the T parameter is not present), default 0.7 in RRF 3.4.0 to 3.6.x, 0.8 in RRF 3.7.0 and later. Use a lower value if your printer uses a powerful print cooling fan that you do not normally run at full PWM.
- **Qn** (RRF 3.5 and later) Q0 (default) = display M307 parameters and suggestion to edit config.g or run M500 when tuning completes, Q1 = Quiet mode (do not display those messages). Use Q1 if you run M303 as part of a macro that saves the tuning result.

### Examples

\

``` cblock
M303 H1 P1 S240 ; tune heater 1 using 100% PWM, target temperature 240C
M303 T0 S205 ; tune the primary heater of tool 0 (RRF 3.2 and later)
```

### Notes

PID Tuning refers to a control algorithm used to tune heating behaviour for hot ends and heated beds. This command computes the process model parameters (see <a href="/User_manual/Reference/Gcodes/M307" class="is-internal-link is-valid-page" target="_blank">M307</a>), which are in turn used to calculate the PID constants. Note that the tuning algorithm will overshoot the target temperature; the amount of overshoot depends on how powerful the heater is. See <a href="/User_manual/Connecting_hardware/Heaters_tuning" class="is-internal-link is-valid-page" target="_blank">Tuning heater temperature control</a>.

Tuning is performed asynchronously. Run M303 with no parameters while a tuning is underway to see the current tuning state, or the last tuning result if the tuning process has already completed.

## M304: Set PID parameters - Bed

*This command is deprecated. Support is discontinued from RepRapFirmware 3.7.*

### Parameters

- *This command can be used without any additional parameters.*
- H: Is the heater number, default 0.
- **Pnnn** proportional (Kp)
- **Innn** integral (Ki)
- **Dnnn** derivative (Kd)

### Examples

\

``` cblock
M304 P1 I2 D3
M304 ; Report parameters
```

### Notes

Sets Proportional, Integral and Derivative values for bed. This command is identical to M301 except that the H parameter (heater number) defaults to zero.

## M305: Set temperature sensor parameters

RepRapFirmware 3: Use M308 instead (see Notes).

### Parameters

- **Pnnn** Heater number (0, 1, 2...) or virtual heater number (100, 101, 102...)
- **S"name"** Heater name (optional). Named virtual heaters are shown in Duet Web Control; anonymous virtual heaters are not.
- **Xnnn** Heater ADC channel, or thermocouple or PT100 adapter channel; defaults to the same value as the P parameter
- **Tnnn** (for thermistor sensors) The thermistor resistance at 25<sup>o</sup>C
- **T"c"** (for MAX31856-based thermocouple sensor daughter boards) The thermocouple type letter, default K
- **Bnnn** If the sensor is a thermistor, this is the Beta value. For the Steinhart-Hart thermistor model, this is the *reciprocal* of the B coefficient
- **Cnnn** If the sensor is a thermistor, this is the Steinhart-Hart C coefficient, default 0
- **Rnnn** If the sensor is a thermistor or PT1000 sensor, this is the Series resistor value, see here for more information: <a href="/User_manual/Connecting_hardware/Temperature_connecting_thermistors_PT1000#the-m305m308-r-parameter" class="is-internal-link is-valid-page" target="_blank">M305 R parameter</a>.
- **Lnnn** If the sensor is a thermistor, this is the ADC low offset. If it is a current loop sensor, this is the temperature when the current is 4mA.
- **Hnnn** If the sensor is a thermistor, this is the ADC high offset. If it is a current loop sensor, this is the temperature when the current is 20mA.
- **Fnn** (where nn is 50 or 60) If the sensor interface uses a MAX31856 thermocouple chip or MAX31865 PT100 chip, this is the local mains frequency. Readings will be timed to optimise rejection of interference at this frequency.
- **Wn** Configure number of wires used to connect PT100 sensor. Should be \[2..4\].

### Examples

\

``` cblock
M305 P1 T100000 R1000 B4200
```

### Description

Sets the parameters for temperature measurement. The example above tells the firmware that for heater 1 (P parameter: 0 = heated bed, 1 = first extruder) the thermistor 25C resistance (T parameter) is 100Kohms, the thermistor series resistance (R parameter) is 1Kohms, the thermistor beta (B parameter) is 4200. All parameters other than P are optional. If only the P parameter is given, the existing values are displayed. DuetWebControl 1.19.2 and newer support optional units to be set by the S parameter in the form of "Heater name \[Unit\]".

### Notes

**Notes - RepRapFirmware 3**

Prior to RRF3, every temperature sensor belonged to a heater. For sensors with no controllable heater (e.g. the MCU temperature sensor) you have to create a "virtual heater" in order to be able to use the sensor. In RRF3, sensors are created and configured independently from heaters, using the M308 command. When creating a heater using M950, you tell it which sensor to use. You must create the sensor before you refer to it in an M950 command. M305 is not used.

**Notes - RepRapFirmware 2.x and earlier**

RepRapFirmware also supports ADC gain and offset correction and a thermistor selection facility. Example:\
\

``` cblock
M305 P1 T100000 R1000 B4200 H14 L-11 X2
```

The H correction affects the reading at high ADC input voltages, so it has the greatest effect at low temperatures. The L correction affects the reading at low input voltages, which correspond to high temperatures. The ADC on the Duet 2 WiFi and Duet 2 Ethernet is self-calibrating, so you should not need to provide any corrections when using these controllers.

The X parameter tells the firmware which temperature sensor channel to use, as follows:

- Channels 0, 1... are the thermistor inputs for heaters 0, 1 etc.
- Channels 100, 101... are MAX31855 thermocouple channels using chip selects CS1, CS2... on the SPI bus, see <a href="/User_manual/Connecting_hardware/Temperature_connecting_thermocouples" class="is-internal-link is-valid-page" target="_blank">Connecting thermocouples</a>.
- Channels 150, 151... are MAX31856 thermocouple channels using chip selects CS1, CS2... on the SPI bus
- Channels 200, 201... are MAX31865 PT100 channels using chip selects CS1, CS2... on the SPI bus, see <a href="/User_manual/Connecting_hardware/Temperature_connecting_PT100" class="is-internal-link is-valid-page" target="_blank">Connecting PT100 temperature sensors</a>.
- Channels 300, 301... are current loop channels using chip selects CS1, CS2... on the SPI bus
- Channels 400, 401... are DHTxx temperature channels. The DATA line of the DHTxx must be connected to one of pins CS1, CS2... on the SPI bus. Specify the sensor type (11 for DHT11, 21 for DHT21 or 22 for DHT22) via the T parameter, e.g. M305 P102 X401 T22 S"DHT temperature"
- Channels 450, 451... are as 400, 401... but specify the corresponding humidity sensor of the DHTxx
- Channels 500, 501... are the thermistor inputs, but configured for PT1000 sensors rather than thermistors. Only the R, H and L parameters are significant, see example below.
- Channel 1000 is the on-chip microcontroller temperature sensor
- Channel 1001 represents the temperature warning and overheat flags on the TMC2660, TMC2224 or other smart drivers on the Duet main board. It reads 0C when there is no warning, 100C if any driver reports over-temperature warning, and 150C if any driver reports over-temperature shutdown.
- Channel 1002 is as channel 1001 but for drivers on the DueX2 or DueX5 expansion board.

If the M305 command for a real heater does not specify a sensor channel and the heater has not been configured yet, then it defaults to using the thermistor associated with that heater.

PT1000 Example:\
\

``` cblock
M305 P1 X501 R2200 ; heater 1 uses a PT1000 connected to thermistor channel 1 which has a 2.2K series resistor (i.e. a Duet 2 Maestro)
```

Note: PT1000 sensors connected to thermistor inputs have lower resolution than PT100 sensors connected via the PT100 daughter board. The accuracy of PT1000 sensors should be very good on the Duet 2 Maestro and generally good on the Duet 2 WiFi and Duet 2 Ethernet. See the <a href="/User_manual/Connecting_hardware/Temperature_connecting_thermistors_PT1000" class="is-internal-link is-valid-page" target="_blank">PT1000 documentation</a> for more details.

Virtual heaters 100, 101 and 102 are preconfigured to use temperature sensor channels 1000, 1001 and 1002 respectively. We suggest you use virtual heaters 103 upwards if you want to create additional virtual heaters.

If you send the following command:\
\

``` cblock
M305 P101
```

you should get the response "Heater 101 uses TMC2660 temperature warnings sensor channel 1001". But as this virtual heater has no name, it doesn't show up in DWC. You can fix that by sending:\
\

``` cblock
M305 P101 S"Drivers"
```

After that, if you go to the "Extra" tab in DWC (where it says Tools/Heaters/Extra), you will see "Drivers" as an entry.

## M307: Set or report heating process parameters

RRF 3.4 and later

RRF 3.3 and 3.2

RRF 3.1 and 3.0

RRF 2.x and 1.20 and later 1.x

##### Parameters

- **Hn** Heater number (0 is usually the bed heater)
- **Rnnn** Heating rate in degC/sec at full power when the heater temperature is close to ambient (RRF 3.2 and later)
- **Dnnn** Dead time in seconds
- **Ennn** Exponent of the cooling rate curve, default 1.35. Used in conjunction with the K parameter (RRF 3.4 and later)
- **Knnn** or **Knnn:nnn** Cooling rate in degC/sec when the heater is 100C above ambient. If one value is given then the cooling rate is calculated as K/((Th-Ta)/100)^E where Th is the heater temperature and Ta is the ambient temperature. If two values are given then the cooling rate is calculated as K\[0\]/((Th-Ta)/100)^E + K\[1\]/((Th-Ta)/100)^E\*F where F is the fan PWM in the range 0 to 1. (RRF 3.4 and later)

**Additional parameters to help control the heating process:**

- **Bn** selects Bang-bang control instead of PID if non-zero. Default at power-up is 0 for extruder heaters, 1 for bed and chamber heaters.
- **Innn** Invert PWM signal (I0 = not inverted, I1 = invert PWM/bang-bang signal for inverted temperature control \[e.g. with Peltier elements\])
- **Snnn** maximum PWM to be used with this heater on a scale of 0 to 1. Default 1.0.
- **Vnnn** VIN supply voltage at which the R parameter was calibrated. This allows the PID controller to compensate for changes in supply voltage. A value of zero disables compensation for changes in VIN voltage. Supply voltage compensation is applied to hot end heaters only, not to bed or chamber heaters.

##### Examples (RRF 3.4 and later)

\

``` cblock
M307 H0 ; report the process parameters for heater 0
M307 H1 R2.186 K0.17:0.11 D5.67 S1.00 V24.0 ; set the process parameters for heater 1
```

##### Notes (RRF 3.4 and later)

- The K parameter is the rate of cooling in degC/sec when the heater is turned off and the temperature is falling through 100C above ambient temperature. The K parameter is calculated as:\
  `K = ( temperature change / time in seconds ) / (( heater temperature - ambient temperature ) / 100 )^E parameter`\
  The K parameter can take a second value to allow RRF to calculate the heater cooling rate with the cooling fan on.\
  `K[fan] = ( temperature change / time in seconds ) / (( heater temperature - ambient temperature ) / 100)^E parameter * F (fan PWM in the range 0 to 1)`\
  The second K value is the additional cooling rate due to the fan running at full PWM.
- The C parameter is deprecated in RRF 3.4.0 and later in favour of the K and E parameters; however, existing M307 commands using C and/or A parameters will continue to work.
- See notes on previous RRF 3.x tabs for all changes since RRF 2.x.

##### Parameters

- **Hn** Heater number (0 is usually the bed heater)
- **Rnnn** Heating rate in degC/sec at full power when the heater temperature is close to ambient (RRF 3.2 and later)
- **Cnnn** or **Caaa:bbb** dominant time Constant of the heating process in seconds. If two values are provided (supported in RRF 3.2 and 3.3), the first value is with the fan off and the second is with the fan on at full PWM.
- **Dnnn** Dead time in seconds

**Additional parameters to help control the heating process:**

- **Bn** selects Bang-bang control instead of PID if non-zero. Default at power-up is 0 for extruder heaters, 1 for the bed heater.
- **Innn** Invert PWM signal (I0 = not inverted, I1 = invert PWM/bang-bang signal for inverted temperature control \[e.g. with Peltier elements\])
- **Snnn** maximum PWM to be used with this heater on a scale of 0 to 1. Default 1.0.
- **Vnnn** VIN supply voltage at which the R parameter was calibrated (RepRapFirmware 1.20 and later). This allows the PID controller to compensate for changes in supply voltage. A value of zero disables compensation for changes in VIN voltage. Supply voltage compensation is applied to hot end heaters only, not to bed or chamber heaters.

##### Examples (RRF 3.2 and 3.3)

\

``` cblock
M307 H0 ; report the process parameters for heater 0
M307 H1 R2.186 C202.1:155.0 D5.67 S1.00 V24.0 ; set the process parameters for heater 1
```

##### Notes (RRF 3.2 and 3.3)

- The A parameter is deprecated in RRF 3.2 and later in favour of the R parameter; however, existing M307 commands using the A parameter will continue to work.
- See notes on previous RRF 3.x tabs for all changes since RRF 2.x.

##### Parameters

- **Hn** Heater number (0 is usually the bed heater)
- **Annn** gAin, expressed as ultimate temperature rise obtained in degC divided by the PWM fraction. For example, if G=180 then at 50% PWM the ultimate temperature rise would be 90C.
- **Cnnn** dominant time Constant of the heating process in seconds.
- **Dnnn** Dead time in seconds

**Additional parameters to help control the heating process:**

- **Bn** selects Bang-bang control instead of PID if non-zero. Default at power-up is 0 for extruder heaters, 1 for the bed heater.
- **Innn** Invert PWM signal (I0 = not inverted, I1 = invert PWM/bang-bang signal for inverted temperature control \[e.g. with Peltier elements\])
- **Snnn** maximum PWM to be used with this heater on a scale of 0 to 1. Default 1.0.
- **Vnnn** VIN supply voltage at which the A parameter was calibrated (RepRapFirmware 1.20 and later). This allows the PID controller to compensate for changes in supply voltage. A value of zero disables compensation for changes in VIN voltage. Supply voltage compensation is applied to hot end heaters only, not to bed or chamber heaters.

##### Examples (RRF 3.1 and 3.0)

\

``` cblock
M307 H0 ; report the process parameters for heater 0
M307 H1 A346.2 C140 D5.3 B0 S0.8 V23.8; set process parameters for heater 1, use PID, and limit heater 1 PWM to 80%
```

##### Notes

- The F parameter is no longer supported. Use M950 to set the frequency in the M950 command that you use to define the heater.
- The I2 parameter is no longer supported, and I3 does the same as I1. You can use M950 to invert the output.
- You can no longer disable a heater using M307 A-1 C-1 D-1. To use the pin for something else, don't create a heater on that pin.

Example:\
\

``` cblock
;RRF 2.x code
M307 H0 F100  ; change heater 0 PWM frequency to 100Hz
M307 H2 A-1 C-1 D-1 ; disable heater 2 so we can use its pin to drive a fan

;RRF 3.x code
M950 H0 C"bed_heat" Q100 T0 ; heater 0 uses the bed_heat pin, sensor 0, PWM frequency 100Hz
; No need to disable heater 2 because we didn't define it in the first place
```

##### Parameters

- **Hn** Heater number (0 is usually the bed heater)
- **Annn** gAin, expressed as ultimate temperature rise obtained in degC divided by the PWM fraction. For example, if G=180 then at 50% PWM the ultimate temperature rise would be 90C.
- **Cnnn** dominant time Constant of the heating process in seconds.
- **Dnnn** Dead time in seconds

**Additional parameters to help control the heating process:**

- **Bn** selects Bang-bang control instead of PID if non-zero. Default at power-up is 0 for extruder heaters, 1 for the bed heater.
- **Innn** Invert PWM signal (I0 = not inverted, I1 = invert PWM/bang-bang signal for inverted temperature control \[e.g. with Peltier elements\], I2 = full PWM signal inversion, I3 = both I1 and I2)
- **Snnn** maximum PWM to be used with this heater on a scale of 0 to 1. Default 1.0.
- **Vnnn** VIN supply voltage at which the A parameter was calibrated (RepRapFirmware 1.20 and later). This allows the PID controller to compensate for changes in supply voltage. A value of zero disables compensation for changes in VIN voltage. Supply voltage compensation is applied to hot end heaters only, not to bed or chamber heaters.
- **Fnnn** PWM frequency to use

##### Notes (RRF 2.x and 1.20 and later 1.x)

- RepRapFirmware 1.16 and later allow the PID controller for a heater to be disabled by setting the A, C and D parameters to -1. This frees up the corresponding heater control pin for use as a general purpose I/O pin to use with the M42 or M280 command. Example: `M307 H2 A-1 C-1 D-1`.

### Order dependency

- **RRF 3.x**: The M307 command must come later in config.g than the M950 command that created the heater number it refers to.

### Notes

- Each heater and its corresponding load may be approximated as a first order process with dead time, which is characterised by the gain, time constant and dead time parameters. The model can be used to calculate optimum PID parameters (including using different values for the heating or cooling phase and the steady state phase), to better detect heater faults, and to calculate feed-forward terms to better respond to changes in the load. Normally these model parameters are found by auto tuning - see <a href="/User_manual/Reference/Gcodes/M303" class="is-internal-link is-valid-page" target="_blank">M303</a> and <a href="/User_manual/Connecting_hardware/Heaters_tuning" class="is-internal-link is-valid-page" target="_blank">Tuning heater temperature control</a>.
- If no M307 command has been used for a heater, RRF uses a default model that depends on whether the heater is assigned to a tool, a bed or a chamber. In RRF 3.7 and later a chamber heater has its own default model, with a dead time of 30 seconds. In RRF 3.7 and later, when a heater on a CAN-connected board is assigned to a tool, bed or chamber, RRF asks that board for its default model, so that a tool board with a non-standard heater can supply suitable values.
- For those platforms that provide power voltage monitoring, the calibration voltage setting allows the heating controller to adjust the power automatically in response to changes in the power supply voltage. For example, if a bed or chamber heater is turned on or off, this may cause the power supply voltage to change a little, which if not corrected for would change the extruder heater power.
- M307 parameters for all heaters are saved to config-override.g using `M500`.

## M308: Set or report sensor parameters

M308 is supported in RepRapFirmware 3. If running RRF2.x or earlier, use M305.

### Parameters

- **Sn** Sensor number
- **P"pin_name"** The name of the control board pin that this sensor uses. For thermistors it is the thermistor input pin name, see <a href="/User_manual/RepRapFirmware/Migration_RRF2_to_RRF3#pin-names" class="is-internal-link is-valid-page" target="_blank">Pin Names</a>. For sensors connected to the SPI bus it is the name of the output pin used as the chip select.
- **Y"sensor_type"** The sensor and interface type. See tabs below. (Also "current-loop")
- **A"name"** Sensor name (optional), displayed in the web interface
- **Uu, Vv** (RRF 3.5 and later, optional, default zero) Temperature reading offset and slope adjustment parameters. The temperature in °C read from the sensor is adjusted as follows: `adjustedReading = (rawReading * (1.0 + v)) + u`

Thermistor

PT1000

PT100

Thermocouple

Temperature/Humidity/Pressure

MCU, board or motor driver temperature

Linear analog

Current loop

Duet 3 ADC daughterboard

Bondtech INDX radiant heat sensor

##### Additional parameters for thermistors

- **Y"sensor_type"** The sensor and interface type: "thermistor"
- **Tnnn** (for thermistor sensors) Thermistor resistance at 25°C
- **Bnnn** Beta value, or the reciprocal of the Steinhart-Hart thermistor model B coefficient
- **Cnnn** Steinhart-Hart C coefficient, default 0
- **Rnnn** Series resistor value. Leave blank to use <a href="/User_manual/Connecting_hardware/Temperature_connecting_thermistors_PT1000#the-m305m308-r-parameter" class="is-internal-link is-valid-page" target="_blank">the default for your board</a>.
- **Lnnn** ADC low offset correction, default 0
- **Hnnn** ADC high offset correction, default 0

##### Thermistor examples

\

``` cblock
M308 S1 P"temp1" Y"thermistor" T100000 B4725 C7.06e-8 ; configure sensor 1 as thermistor on pin temp1
```

##### Thermistor notes

- See also <a href="/User_manual/Connecting_hardware/Temperature_connecting_thermistors_PT1000" class="is-internal-link is-valid-page">Connecting thermistors and PT1000 temperature sensors</a>

##### Additional parameters for PT1000 sensors

- **Y"sensor_type"** The sensor and interface type: "pt1000"
- **Rnnn** Series resistor value. Leave blank to use <a href="/User_manual/Connecting_hardware/Temperature_connecting_thermistors_PT1000#the-m305m308-r-parameter" class="is-internal-link is-valid-page" target="_blank">the default for your board</a>.
- **Lnnn** ADC low offset correction, default 0
- **Hnnn** ADC high offset correction, default 0

##### PT1000 examples

\

``` cblock
M308 S1 P"temp1" Y"pt1000"                            ; configure sensor 1 as PT1000 on pin temp1
```

##### PT1000 notes

- See also <a href="/User_manual/Connecting_hardware/Temperature_connecting_thermistors_PT1000" class="is-internal-link is-valid-page">Connecting thermistors and PT1000 temperature sensors</a>

##### Additional parameters for MAX31865-based PT100 sensors

- **Y"sensor_type"** The sensor and interface type: "rtd-max31865"
- **Rnnn** Reference resistor value. Leave blank to use the default for your SPI daughterboard.
- **Wnnn** Number of wires used to connect the PT100 sensor (2, 3, or 4).
- **Fnn** (where nn is 50 or 60) The local mains frequency. Readings will be timed to optimise rejection of interference at this frequency.

##### PT100 examples

\

``` cblock
M308 S1 P"spi.cs1" Y"rtd-max31865"                    ; configure sensor 1 as PT100 on pin spi.cs1
```

##### PT100 notes

- See also <a href="/User_manual/Connecting_hardware/Temperature_connecting_PT100" class="is-internal-link is-valid-page">Connecting PT100 temperature sensors</a>

##### Additional parameters for MAX31856 and MAX31855-based thermocouple sensors

- **Y"sensor_type"** The sensor and interface type: "thermocouple-max31855" or "thermocouple-max31856"
- **K"c"** The thermocouple type letter, default K. Supported only on MAX31856-based sensors. MAX31855-based sensors support a single thermocouple type depending on which variant of the MAX31855 chip is used. Duet thermocouple daughter boards using MAX31855 always support type K.
- **Fnn** (where nn is 50 or 60) The local mains frequency. Readings will be timed to optimise rejection of interference at this frequency. Supported only on MAX31856-based sensors.

##### Thermocouple examples

\

``` cblock
M308 S1 P"spi.cs1" Y"thermocouple-max31856"           ; configure sensor 1 as K-type thermocouple via CS pin spi.cs1 
```

##### Thermocouple notes

- See also <a href="/User_manual/Connecting_hardware/Temperature_connecting_thermocouples" class="is-internal-link is-valid-page">Connecting thermocouples</a>

##### Additional parameters for Temperature/Humidity/Pressure sensors

- **Y"sensor_type"** The sensor and interface type:\
  "dht21", "dht22", "dht-humidity" - for DHT sensors\
  "bme280", "bme-pressure", "bme-humidity" - BME280 sensors\
  "bme68x", "bme68x-pressure", "bme68x-humidity", "bme68x-gas" - BME680/688 sensors (RRF 3.7 and later) and BME690 sensors (RRF 3.7.1 and later)
- **P"nnn"** parameter for "dht-humidity", "bme-pressure", "bme-humidity", "bme68x-pressure", "bme68x-humidity" and "bme68x-gas"

##### Temperature/Humidity/Pressure examples

\

``` cblock
M308 S10 P"0.spi.cs1" Y"dht22" A"Filament Temp"       ; define DHT22 temperature sensor
M308 S11 P"S10.1" Y"dhthumidity" A"Filament Hum[%]"   ; Attach DHT22 humidity sensor to secondary output of temperature sensor
```

\

``` cblock
M308 S10 P"spi.cs1" Y"bme68x" A"Chamber Temp"         ; define BME68x temperature sensor (primary)
M308 S11 P"S10.1" Y"bme68x-pressure" A"Chamber Pres"   ; attach BME68x pressure output (secondary output 1)
M308 S12 P"S10.2" Y"bme68x-humidity" A"Chamber Hum[%]" ; attach BME68x humidity output (secondary output 2)
M308 S13 P"S10.3" Y"bme68x-gas" A"Chamber Gas[ohm]"    ; attach BME68x gas resistance output (secondary output 3)
```

##### Temperature/Humidity/Pressure notes

- "dht11" is supported in firmware up to RRF 3.3, but removed from RRF 3.4 onward. DHT11 sensors are no longer recommended for new designs, so replace them with a BME280 sensor instead.
- "bme280" is only supported in RRF 3.5 and later, and only on Duet 3 boards.
- DHT sensors provide a primary temperature output and an additional output providing humidity. To access the humidity output of a DHT sensor you must first configure the primary sensor of type "dht21" or "dht22". Then you can configure "dht-humidity" to be attached to the DHT sensor's secondary output, by specifying port `P"Snnn.1"` where **nnn** is the sensor number of the primary sensor.
- Similarly, BME280 sensors provide a primary temperature output and two additional outputs providing pressure and humidity. To access the additional output of a BME280 sensor you must first configure the primary sensor of type "bme280". Then you can configure sensor "bme-pressure" to be attached to the BME280 sensor's secondary output, by specifying port `P"Snnn.1"` where nnn is the sensor number of the primary sensor; and you can configure sensor "bme-humidity" to be attached to the BME280 sensor's secondary output by specifying port `P"Snnn.2"`. If the BME280 is connected to a CAN-connected expansion board then you must also prefix the port name with the CAN address of that board, e.g. `P"10.S20.1"`.
- BME680 and BME688 sensors are supported from RRF 3.7, and BME690 sensors from RRF 3.7.1, only on Duet 3 boards. They connect via SPI and the wiring is identical to the BME280. They provide a primary temperature output and three additional outputs providing pressure, humidity and gas resistance. To use a BME68x sensor, first configure the primary sensor of type "bme68x" with the SPI chip select pin. Then configure "bme68x-pressure" with port `P"Snnn.1"`, "bme68x-humidity" with port `P"Snnn.2"`, and "bme68x-gas" with port `P"Snnn.3"`, where **nnn** is the sensor number of the primary sensor. If the sensor is connected to a CAN-connected expansion board, prefix the port name with the CAN address of that board, e.g. `P"10.S10.1"`.
- The gas resistance output ("bme68x-gas") reports the resistance in ohms of the MOX gas sensing element. It returns -1.0 when the most recent gas reading is not valid (the sensor requires a heating cycle before the first valid reading). The gas resistance value depends on the heater temperature profile programmed into the sensor (RRF uses a fixed profile of 320°C for 150ms) and on ambient air quality; refer to the Bosch BME68x documentation for guidance on gas resistance interpretation.
- See also <a href="/User_manual/Connecting_hardware/Temperature_connecting_DHT" class="is-internal-link is-valid-page">Connecting digital humidity and temperature sensors</a>.

- **Y"sensor_type"** The sensor and interface type:\
  "drivers"\
  "mcu-temp" (see note below regarding "mcu-temp" support on Duet 3 Mini 5+)\
  "board-temp" (only in firmware 3.7.0 and later, on boards with embedded thermistors)\
  "drivers-duex" (only supported by Duet WiFi/Ethernet with an attached DueX2 or DueX5).

##### MCU/board/motor driver temperature examples

\

``` cblock
M308 S10 Y"mcu-temp" A"MCU"                              ; defines sensor 10 as MCU temperature sensor
M308 S11 Y"drivers" A"Duet stepper drivers"              ; defines sensor 11 as stepper driver temperature sensor
M308 S12 Y"drivers-duex" A"Duex stepper drivers"         ; for Duet 2 WiFi/Ethernet with DueX2/5, defines sensor 12 as DueX2/5 stepper driver temps
M308 S13 Y"board-temp" P"123.dummy" A"Motor temperature" ; for M23 motors or INDX tool board with firmware 3.7.x
```

To read MCU and driver temperatures on an expansion board connected to a Duet 3 mainboard, put the CAN address at the start of a dummy P parameter. For example, a board at CAN address 1 would use:\
\

``` cblock
M308 S12 Y"mcu-temp" P"1.dummy" A"3HC MCU"
M308 S13 Y"drivers" P"1.dummy" A"3HC Steppers"
```

##### MCU/board/motor driver temperature notes

- Most Trinamic drivers used on Duets do not report temperature; rather, they report one of: temperature OK, temperature overheat warning, and temperature overheat error. RRF translates these three states into readings of 0C, 100C and 150C. The exception is the TMC2240, which reports its actual temperature.
- `mcu-temp` on Duet 3 Mini 5+ and expansion boards: The SAME54P20A chip used in the Duet 3 Mini 5+ and the SAME51 chips used on many expansion boards have on-chip temperature sensors, but the errata document for the chip family says it doesn't work. In practice it does usually appear to work, so RRF supports it. As the chip manufacturer advises that it is not supported and should not be used, we can't promise that it will give useful readings on all boards. It will be removed if it causes significant support issues. Please report any issues in the <a href="https://forum.duet3d.com/" class="is-external-link" target="_blank" rel="noreferrer">Duet3D support forum</a>.
- From RRF 3.4.0 `drivertemp` is changed to `drivers` to match the main board.
- `board-temp` is supported only on the M23CL and the INDX tool board, and only in firmware 3.7.x and later. In firmware 3.7.x and later the board temperature sensor on these boards can no longer be configured as a thermistor.

##### Additional parameters for linear analog sensors

- **Y"sensor_type"** The sensor and interface type: "linear-analog"
- **Fn** F0 = unfiltered (fast response), F1 = filtered (slower response, but noise reduced and ADC oversampling used to increase resolution). F1 is only available when using a port intended for thermistors, not when using a general input port.
- **Bnnn** The temperature or other value when the ADC output is zero
- **Cnnn** The temperature or other value when the ADC output is full scale

##### Linear analog examples

##### Linear analog notes

##### Additional parameters for current loop sensors

- **Y"sensor_type"** The sensor and interface type: "current-loop". The sensor is read through an MCP3204 ADC on the SPI bus. P is the name of the output pin used as the chip select.
- **Lnnn** The temperature when the current is 4mA, default 385
- **Hnnn** The temperature when the current is 20mA, default 1600
- **Cn** The ADC channel number, default 0
- **Dn** D1 = differential input, D0 = single-ended input (default)

##### Additional parameters for Duet 3 ADC daughterboard

- **Y"sensor_type"** The sensor and interface type: "ads131.chan0.u" or "ads131.chan0.b" depending on whether unipolar or bipolar operation is required
- **P"pin_name"**\
  **Channel 0**: "spi.cs0" if using a 6HC main board, "spi.cs1" for other main boards; except that if this daughter board is fitted on top of another Duet3D daughter board then add 2 to the spi.cs number.\
  **Channel 1**: "Sxx.1" where xx is the sensor number of the first channel\
  (note you need to prepend the expansion board CAN address if the sensor is on an expansion board)
- **Bnnn** the reading required when the ADC reading is at minimum (typically with 0V output from the sensor). Defaults to 0 if not provided.
- **Cnnn** the reading required when the ADC reading is at maximum (typically with 10V output from the sensor). Defaults to 100 if not provided.

##### Duet 3 ADC daughterboard examples

\

``` cblock
M308 S10 Y"ads131.chan0.u" P"spi.cs0" ; range default 0-100
M308 S20 Y"ads131.chan0.u" P"123.spi.cs0" B0.0 C1000.0 ;sensor on expansion board with CAN address 123, range 0-1000
M308 S12 Y"ads131.chan0.u" P"spi.cs3" B-10.0 C10000.0 ; range -10 to 10000, second ADC board stacked
M308 S11 Y"ads131.chan1" P"S10.1" ;secondary sensor using default B and C values
M308 S21 Y"ads131.chan1" P"123.S20.1" B0.0 C5000.0 ; second channel for sensor on expansion board with CAN address 123 range 0-5000
```

##### Duet 3 ADC daughterboard notes

- Duet 3 ADC daughterboard sensors: "ads131.\*\*\*" are only supported in RRF 3.6 and later, and only on Duet 3 boards.
- See also <a href="/Duet3D_hardware/Accessories/Duet_3_ADC_daughterboard" class="is-internal-link is-valid-page">Duet 3 ADC daughterboard</a>.

##### Additional parameters for Bondtech INDX radiant heat sensor

- **Y"sensorType"** The sensor type:\
  "thermopile_tpis.object" for the primary sensor\
  "thermopile_tpis.ambient" for the ambient temperature sensor\
  "thermopile_tpis.environment" for the thermistor that senses the temperature of the tool close to the sensor
- **Tnnnn** Resistance of the auxiliary thermistor at 25C
- **Bnnnn** B parameter of the auxiliary thermistor
- **Cnnnn** C parameter of the auxiliary thermistor
- **Rnn** Exponent used by the model used to calculate temperature from radiant heat. Must be between 3.8 and 4.4, default 4.2.
- **Fnn** Combined field of view and radiance of the object, as a fraction of 256.
- **Wnn** Combined field of view and radiance of the environment, as a fraction of 256.

##### Bondtech INDX radiant heat sensor examples

\

``` cblock
M308 S1 Y"thermopile_tpis.object" P"121.i2c" A"Thermopile"                 ; configure thermopile main output
M308 S2 Y"thermopile_tpis.ambient" P"121.S1.1" A"Thermopile ambient"       ; configure thermopile ambient output (optional)
M308 S3 Y"thermopile_tpis.environment" P"121.S1.2" A"Hot end surround"     ; configure nozzle environment output (optional)
```

##### Bondtech INDX radiant heat sensor notes

- All parameters except Y are provided on a temporary basis for use by developers. Do not use those parameters unless instructed to do so by Duet3D or Bondtech.

### Notes

- M308 can be used in the following ways:
  - **M308 Snn Y"type" \[other parameters\]**: delete sensor nn if it exists, create a new one with default settings, and configure it using the other parameters. At least the pin name must also be provided, unless the sensor doesn't use a pin (e.g. MCU temperature sensor).
  - **M308 Snn**: report the settings of sensor nn. This will also report the last error on that sensor if applicable
  - **M308 Snn P"nil"**: delete sensor nn
  - **M308 Snn \[any other parameters except Y\]**: amend the settings of sensor nn

- Sensor type names obey the same rules as <a href="/User_manual/RepRapFirmware/Migration_RRF2_to_RRF3#pin-names" class="is-internal-link is-valid-page" target="_blank">Pin Names</a>, i.e. case is not significant, neither are hyphen and underscore characters.

- This <a href="https://docs.google.com/spreadsheets/d/1BarZC6ZoZMMZEtqQEDzc9_jm_4lyDahxGNOvL-Pf_5s" class="is-external-link" target="_blank" rel="noreferrer">spreadsheet</a> can help to understand the U and V parameters for Linear Temperature Compensation

- All Duets have some degree of auto-calibration to measure and cancel gain and offset errors in the analog-to-digital converters (ADC). The L and H parameters override auto-calibration. For more information on tuning Duet ADCs, see <a href="/User_manual/Connecting_hardware/Temperature_connecting_thermistors_PT1000#when-to-calibrate" class="is-internal-link is-valid-page">Connecting thermistors and PT1000 temperature sensors - When to calibrate</a>.

- This code replaces M305 in RepRapFirmware 3. RepRapFirmware 3 allows sensors to be defined independently of heaters. The association between heaters and sensors is defined using M950.

- When converting from older versions of RRF to RRF3 you must replace each M305 command by a similar M308 command, which must be earlier in config.g than any M950 command that uses it. You must also use M950 to define each heater that you use, because there are no default heaters.\
  Example - old code:

  ``` cblock
  M305 P0 T100000 B3950 ; bed heater uses a B3950 thermistor
  M305 P1 T100000 B4725 C7.06e-8 ; E0 heater uses E3D thermistor
  ```

  New code:

  ``` cblock
  M308 S0 P"bed_temp" Y"thermistor" T100000 B3950 ; define bed temperature sensor
  M308 S1 P"e0temp" Y"thermistor" T100000 B4725 C7.06e-8 ; define E0 temperature sensor
  M950 H0 C"bed_heat" T0 ; heater 0 uses the bed_heat pin, sensor 0
  M950 H1 C"e0heat" T1 ; heater 1 uses the e0heat pin and sensor 1
  ```

## M309: Set or report heater feedforward

Supported in RepRapFirmware v3.4 and later

### Usage

- M309 Pn Saaa:bbb Tddd:eee:fff Aggg

### Parameters

- **Pn** Tool number
- **Saaa:bbb:ccc...** Feedforward PWM coefficients. The number of coefficients provided must equal the number of heaters configured for the tool when it was created (see M563), or be 1, in which case that coefficient is used for all the heaters of the tool.
- **Tddd:eee:fff...** Feedforward temperature increase coefficients. The number of coefficients provided must equal the number of heaters configured for the tool when it was created (see M563), or be 1, in which case that coefficient is used for all the heaters of the tool. Supported in RRF 3.6.0 and later.
- **Aggg** Feedforward advance time in milliseconds, maximum 50. RRF will attempt to apply the temperature and PWM adjustment this time in advance of the start of the corresponding move. This advance time may not always be achieved, for example when commencing movement from standstill. Supported in RRF 3.6.0 and later.

### Description

Heater feedforward allows for better regulation of heater temperature, when subjected to changing fan speeds or extrusion rates. RepRapFirmware supports a number of methods of heater feedforward:

- Fan speed to heater power feedforward is calibrated during heater tuning with M303, and stored in the M307 K parameter. This increases heater power, to maintain current temperature, as fan speed increases.
- Extrusion rate to heater power feedforward is configured by M309 S parameter. This increases heater power, to maintain current temperature, as extrusion rate increases.
- In RRF 3.6.0 and later, heater temperature feedforward is configured by M309 T and A parameters. This changes the temperature setpoint as extrusion rate changes, so temperature can be set lower when going slow, and higher when going faster.

Generally, heater feedforward is intended for high-flow hot ends or pellet extruders. It's not normally needed on regular hot ends with a 0.4mm or similar size nozzle where the temperature drop caused by extrusion is less than 1C. Heater temperature feedforward is useful when there are big changes in extrusion speed through a job.

### Notes

- If the P parameter is not provided, the current tool is assumed. If the S, T and A parameters are not provided, the existing coefficients are reported.
- The units of S are PWM fraction (on a scale of 0 to 1) per mm/sec of filament forward movement. As a rough guide, 1.75mm PETG filament extruded at 235C requires a value of about 0.0475.
- The units of T are degrees Celsius per mm/sec of filament forward movement.
- Feedforward is not applied to nonprinting moves, i.e. extruder moves only, with no other movement parameters. Typically these are retract, reprime, and filament loading moves.
- In RRF 3.6.0 and later, tool heater feedforward based on extrusion rate now works on heaters attached to CAN-connected expansion and tool boards.
- For calibration and examples, see the <a href="/User_manual/Connecting_hardware/Heaters_tuning#heater-feedforward" class="is-internal-link is-valid-page">heater feedforward</a> section of the 'Tuning the heater temperature control' wiki page.

## M350: Set microstepping mode

### Usage

- M350 Xnn Ynn Znn Enn Inn

### Parameters

- *Not all parameters need to be used, but at least ***one*** should be used. As with other commands, RepRapFirmware reports the current settings if no parameters are used*.
- **Xnn** Set stepping mode for the X axis
- **Ynn** Set stepping mode for the Y axis
- **Znn** Set stepping mode for the Z axis
- **Enn** Set stepping mode for Extruder 0 (use Enn:nn:nn etc. for multiple extruders)
- **Inn** Enable (nn=1) or disable (nn=0) microstep interpolation mode for the specified drivers, if they support it. All Duet 3 boards, and Duet 2 Maestro, support interpolation at all microstep settings. Duet 2 WiFi/Ethernet support interpolation (to x256 microstepping) only when configured for x16 microstepping.

**Modes (nn)**

- 1 = full step
- 2 = half step
- 4 = quarter step
- 8 = 1/8 step
- 16 = 1/16 step
- 32 = 1/32 step
- 64 = 1/64 step
- 128 = 1/128 step
- 256 = 1/256 step

### Order dependency

This command must be later in config.g than any M584 command.

### Examples

\

``` cblock
M350 Z1 ;set the Z-axis' driver to use full steps
M350 E4:4:4 ;set extruders 0-2 to use quarter steps
```

When M350 is processed, the steps/mm will be adjusted automatically to allow for any changes in microstepping. Therefore you can either:

a\) Set Steps/mm correctly for the default 1/16 microstepping, then set the microstepping to the desired amount using M350:\
\

``` cblock
M92 X80 Y80 Z400 ; set axis steps/mm
M92 E420:430 ; set extruder 0 and 1 steps/mm
M350 X128 Y128 Z128 E128:128 ; set microstepping
```

or

b\) Set the microstepping using M350 and then set the correct steps/mm for that microstepping amount:\
\

``` cblock
M350 X128 Y128 Z128 E128:128 ; set microstepping
M92 X640 Y640 Z3200 ; set axis steps/mm @128 microstepping
M92 E3360:3440 ; set extruder 0 and 1 steps/mm
```

Assuming that in the first example the microstepping was initially at the default x16, both the above examples result in the same steps/mm settings.

### Notes

- RepRapFirmware does not support individual motor settings where an axis has multiple motors connected to different stepper drivers. The first parameter specified will be used for all motors on the axis. You should use identical motors on any axis that has more than one motor to avoid unexpected behaviour.\
  Example: If you have two motors on your Z axis, physically connected to Z and E0 stepper drivers, configured with M584 Z2:3, set M350 Z16, not M350 Z16,16
- Microstep interpolation at all microstep settings is supported on all Duet 3 boards with onboard drivers (TMC5160, TMC2160 or TMC2209), and on Duet 2 Maestro (TMC2224 drivers). The TMC2660 drivers used on the Duet 2 WiFi and Duet 2 Ethernet support microstep interpolation, but only when microstepping is set to 16. In other configurations, specifying I1 has no effect.
- When using external drivers, the microstepping mode (M350) is not controlled by firmware configuration. It is set by the external stepper driver, usually using jumpers to set the 'pulses per rotation'.

## M374: Save height map

### Parameters

- **P"filename"** Name of the file to save to

### Usage

- M374
- M374 P"MyAlternateHeightMap.csv"

### Notes

This saves the grid parameters and height map into the specified file, or the default file **heightmap.csv** if no filename was specified. To load the height map automatically at startup, use command G29 S1 or M375 in the config.g file.

The G29 S0 command automatically saves the height map to file, therefore you do not need to use M374 after G29 S0.

## M375: Load height map

Loads the grid matrix file

### Parameters

- **P"filename"**

### Examples

\

``` cblock
M375
M375 P"MyAlternateHeightMap.csv"
```

### Notes

Without parameters, this command loads the default grid (**sys/heightmap.csv**). With a specified filename it attempts to load the specified grid. If the specified file is not available, it reports an error and bed compensation is disabled, because the current grid is cleared before the file is opened.

In RepRapFirmware this command is equivalent to the G29 S1 command.

## M376: Set bed compensation taper

### Parameters

- **Hnnn** Height (mm) over which to taper off the bed compensation

### Examples

\

``` cblock
M376 H10
```

### Notes

This command specifies that bed compensation should be tapered linearly over the specified height, so that full bed compensation is applied at Z=0 and no bed compensation is applied when Z is at or above that height. If H is 1.0mm or less then tapering is not applied. So you can use M376 H0 to disable tapering.

RepRapFirmware does not adjust the extrusion factor to account for the layer height varying when tapered bed compensation is used. Therefore it is recommended that the taper height be set to at least 20x the maximum error in the height map, so that the maximum amount of the resulting over- or under- extrusion is limited to 5%.

## M400: Wait for current moves to finish

### Parameters

- **Sn** (RRF 3.5.0 and later only, optional, default 0) Accepted but has no effect: the axes and extruders are released as described under Notes whether S0 or S1 is given

### Examples

\

``` cblock
M400     ; wait until motion stops, in RRF 3.5.0 and later with multiple motion systems release owned axes and extruders
```

### Notes

Finishes all current moves and thus clears the buffer. G4 P0 waits the same way when the input stream has commanded motion since it last waited for motion to stop.

In RRF 3.5.0 and later with multiple motion systems, waiting for motion to stop releases the axes and extruders owned by the current motion system, except the X and Y axes and the extruders used by its current tool. Every command that waits for motion to stop does this, including G4, so M400 S1 does not keep the axes owned. Owned axes are only kept while a homing, probing or tool change macro is running.

In RRF 3.7 and later, M400 re-reads the machine position from the motors only when a move may have stopped short of its target, for example a homing, probing or stall-detection move. Earlier versions did so on every M400, which quantised the current position to whole motor steps and could distort a following G2 or G3 arc.

## M401: Deploy z-probe

### Parameters

- **P** Probe number (RRF 3.01 and later)

### Examples

\

``` cblock
M401
M401 P1
```

This runs macro file **sys/deployprobe#.g** (where \# is the probe number) if it exists, otherwise **sys/deployprobe.g** if it exists. In RRF 3.5 and later, the probe number is passed to **sys/deployprobe.g** as parameter K.

After M401, probing commands such as G30 and G29 do not run the deploy and retract macros for that probe, until M402 is used to retract it.

## M402: Retract z-probe

### Parameters

- **P** Probe number (RRF 3.01 and later)

### Examples

\

``` cblock
M402
M402 P1
```

### Notes

This runs macro file **sys/retractprobe#.g** (where \# is the probe number) if it exists, otherwise **sys/retractprobe.g** if it exists. In RRF 3.5 and later, the probe number is passed to **sys/retractprobe.g** as parameter K.

## M404: Filament diameter

**Deprecated in RRF 3.6 and later; use M200 instead**

### Parameters

- **Nnnn** Filament diameter (in mm)
- **Dnnn** Nozzle diameter (in mm) (ignored in firmware 3.4.0 and later)

### Examples

\

``` cblock
M404 N1.75
M404 N3.0 D1.0 ; See note below about D parameter
```

### Notes

Sets the nominal filament width (3mm, 1.75mm), or displays the nominal filament width if sent without parameters.

In older versions of RRF the 'D' parameter was used to properly detect the first layer height when files are parsed or a new print is being started. From RRF 3.4.0 the D parameter is ignored and no longer used in detecting the first layer height.

The filament diameter specified using this command is only used by the print monitor, and only when the slicer is Pathio (which is no longer maintained) or a very old version of KissSlicer, because those slicers report the filament usage by volume instead of by length.

The filament diameter specified using this command is separate from the per-extruder filament diameter specified using the M200 command and is not exposed in the object model.

## M408: Report JSON-style response

**Deprecated in RRF 3.3 and later; not supported in RRF 3.7.0 and later.** Use M409 instead to get a response from the Object Model, which provides more information.

### Parameters

- **Snnn** Response type
- **Rnnn** Response sequence number (ignored in RRF 3.6)

### Examples

\

``` cblock
M408 S0
```

### Usage

This reports a JSON-style response by specifying the desired type using the 'S' parameter. The following response types are supported in RRF 3.5 and earlier. Only types 0 and 1 are supported in RRF 3.6.x.

- Type 0 is a short-form response, similar to the response used by older versions of the web interface.
- Type 1 is like type 0 except that static values are also included.
- Type 2 is similar to the response provided by the web server for Duet Web Control.
- Type 3 is an extended version of type 2 which includes some additional parameters that aren't expected to change very frequently.
- Type 4 is an extended version of type 2 which may be used to poll for current printer statistics.
- Type 5 reports the current machine configuration.

Here is an example of a type 0 response from RRF 3.6.3 on a Duet 3 MB6HC with one tool, with fans 0 and 1 configured:\
\

``` cblock
{"status":"I","heaters":[24.6,25.1],"active":[0.0,0.0],"standby":[0.0,0.0],"hstat":[0,0],"pos":[0.000,0.000,0.000],"machine":[0.000,0.000,0.000],"sfactor":100.0,"efactor":[100.0],"babystep":0.000,"tool":0,"probe":"0","fanPercent":[0.0,0,100,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1],"fanRPM":[-1,3120],"homed":[0,0,0],"msgBox.mode":-1}
```

The response is sent as a single line with a newline character at the end. The meaning of the fields is:

**status**: I=idle, P=printing from SD card, S=stopped (i.e. needs a reset), C=running config file (i.e. starting up), A=paused or cancelling a print, D=pausing, R=resuming from a pause, B=busy (e.g. running a macro), F=performing firmware update, O=off (no motor power), M=simulating, T=changing tool\
**heaters**: current heater temperatures. The first value is bed heater 0 (0.0 if there is no bed heater), followed by heaters 1 upwards to the highest heater used by a tool\
**active**: active temperatures of the heaters\
**standby**: standby temperatures of the heaters\
**hstat**: status of the heaters, 0=off, 1=standby, 2=active, 3=heater fault. Heater 0 is normally the bed heater, heaters 1, 2... are the extruder heaters.\
**pos**: the user positions of the visible axes for the current tool (if a tool is selected), or of the print head reference point if no tool is selected\
**machine**: the machine positions of the visible axes\
**sfactor**: the current speed factor (see M220 command)\
**efactor**: the current extrusion factors (see M221 command), one value per extruder\
**babystep**: the Z baby stepping offset (see M290 command)\
**tool**: the selected tool number. A negative number typically means no tool selected.\
**probe**: the Z-probe reading\
**fanPercent**: the first value is the print cooling fan speed of the current tool. It is followed by one value for each fan number up to the maximum number of fans, in percent of maximum, or -1 if that fan does not exist\
**fanRPM**: the RPM of each fan up to the highest configured fan number, or -1 if the fan has no tacho input\
**homed**: the homed status of the X, Y and Z axes (and U, V, W if they exist), or towers on a delta. 0=axis has not been homed so position is not reliable, 1=axis has been homed so position is reliable.\
**fraction_printed**: the fraction of the file currently being printed that has been read and at least partially processed. Only present if a print is in progress.\
**msgBox.mode**, **msgBox.seq**, **msgBox.timeout**, **msgBox.controls**, **msgBox.msg**, **msgBox.title**: the current message box (see M291 command). msgBox.mode is -1 if there is no message box, and the other fields are then not present.\
**timesLeft**: type 0 only. An array of the estimated remaining print times (in seconds), based on the proportion of the file read and the proportion of the total filament consumed. The third value is always 0. Only present if a print from SD card is in progress.

The type 1 response comprises these fields plus some additional ones that do not generally change and therefore do not need to be fetched as often. The extra fields include:

**geometry**: the kinematics name, for example "cartesian" or "delta"\
**axes**: the number of visible axes\
**totalAxes**: the total number of axes, including hidden axes\
**axisNames**: the axis letters\
**volumes**: the number of SD card slots available\
**numTools**: the number of available tools numbered contiguously starting from 0\
**myName**: the name of the printer\
**firmwareName**: the name of the firmware, "RepRapFirmware"

The fields may be in any order in the response. Other implementations may omit fields and/or add additional fields.

### Notes

- In RRF 3.6.0, support for M408 with S parameter other than 0 and 1 has been removed. Note, M408 has been deprecated for a long time. M408 with S=0 and S=1 is still supported in RRF 3.6.0 for the benefit of users with very old PanelDue displays; this support was removed in RRF 3.7.0, so PanelDue displays with ATSAM3S2BA processors are not supported by RRF 3.7.0 and later.
- For a more detailed comparison of type 2 - 5, see <a href="https://github.com/Duet3D/RepRapFirmware/wiki/JSON-responses" class="is-external-link" target="_blank" rel="noreferrer">Status Responses</a>.
- Old PanelDue firmware uses only M408 S0 and M408 S1.

## M409: Query object model

### Parameters

- **K"key"** Key string, default empty
- **F"flags"** Flags string, default empty
- **Rnnn** Pass through request to RepRapFirmware (only for SBC mode, v3.5.2 or later)
- **Innn** Increment sequence number of the given key (reserved for internal usage ONLY)

### Examples

\

``` cblock
M409 K"move.axes" F"f"          ; report all frequently-changing properties of all axes
M409 K"move.axes[0]" F"v,n,d4"  ; report all properties of the first axis, including values not normally reported, to a maximum depth of 4
M409 K"move.axes[].homed"       ; for all axes, report whether it is homed
M409 K"#move.axes"              ; report the number of axes
M409 F"v"                       ; report the whole object model to the default depth
```

### Usage

The key string is just the path to the object model variables wanted, with the following extensions:

- An element that is an array may be followed by either \[*number*\] to select just one element, or by \[\] to select all elements and report the results as an array
- The path may be preceded by \# in which case the path must refer to an array and just the number of array elements is returned

An empty key string selects the entire object model. Note, the entire object model may be very large, so there is typically insufficient buffer space to construct a JSON response that represents the whole object model. For this reason, RepRapFirmware sets a default maximum depth of 1 if the key string is empty or not present and the 'f' flag is not included in the flags string.

The flags string may include one or more of the following letters:

- f: return only those values in the object model that typically change frequently during a job
- v: Verbose: include values that are rarely needed and not normally returned
- n: include fields with null values
- o: include obsolete fields (v3.3 and newer)
- d: limit the depth of the reported tree to the specified number following the letter 'd'. Objects at the maximum depth will be returned as {}.
- a: use this only when the key requested is an array, e.g. "tools" or "move.axes". When an array contains a lot of data, it may not be possible to return the entire array in one go. This parameter directs RRF to fetch array elements starting at the number that follows the letter 'a', default 0. The "next" field in the reply indicates the index of the first array element that was not fetched, or 0 if there are no more elements to fetch.
- i: when the 'f' flag is used, also include the fields of the current message box (`state.messageBox`)
- s: report bitmaps as integers instead of as arrays of bit numbers
- p: this indicates that the requesting device is PanelDue or a similar device. It causes RRF not to return fields that are not of interest to PanelDue, thereby shortening the response. Supported in RRF 3.6.0 and later; ignored by earlier RRF versions.

The flags string may optionally use spaces or commas to separate the individual flags

The response is a JSON object of the following form:\
{"key":"*key*","flags":"*flags*","result":*object-value*}

If the key string is malformed or refers to a property that does not exist in the object model, the result field is **null**.

### Notes

- For details of the Object Model supported by RepRapFirmware, see <a href="https://github.com/Duet3D/RepRapFirmware/wiki/Object-Model-Documentation" class="is-external-link" target="_blank" rel="noreferrer">Object Model of RepRapFirmware</a>.
- From RRF 3.6.0 some floating point values in the object model returned by M409 are now expressed using exponential format.
- In RRF 3.7.0 and later, fields `firmwareDate`, `firmwareFileName`, `iapFileNameSBC`, `iapFileNameSD`, `uniqueId` and `wifiFirmwareFileName` of `boards[0]`, and field `network.interfaces[].type`, are reported only when the 'v' flag is used.
- As of RRF 3.5.0 some arrays in the M409 response may be truncated under some conditions, to ensure that the response will fit in the available buffer space. Currently the only array affected is move.axes\[\] which is truncated to 5 elements (6 elements when the 'p' flag is used) unless the 'f' flag is included. To retrieve the entire array, make a request for key "move.axes" with flag "a0".
- SBC note: When keys are queried that are provided by DSF, potential flags are ignored.

## M425: Configure backlash compensation

Supported in RRF 3.5 and later.

### Parameters

- **X,Y,Z,A,B...** Backlash in mm for the specified axis motor
- **Snn** (optional) Distance multiplier, 1 to 100, default 10

This command tells RRF to insert additional steps when the specified motors reverse direction, to compensate for backlash. The additional steps are inserted over a distance of at least the distance multiplier times the amount of backlash. For example, a multiplier of 10 and a backlash of 0.5mm would mean that the backlash steps would be inserted over as many moves as needed to make up at least 5mm of movement. If the multiplier is set too low then missed steps could result.

The X,Y,Z... parameters refer to individual motors or sets of motors, not Cartesian axes. For example, on a CoreXY machine the X parameter defines the backlash compensation applied to the X motor, and the Y parameter defines the backlash compensation applied to the Y motor.

M425 with no parameters reports the current backlash compensation settings. The settings can also be read from the object model in `move.axes[].backlash` and `move.backlashFactor`.

### Examples

\

``` cblock
M425 X0.15 Y0.23 S5
```

### Limitations

- If M584 is used to configure multiple drivers for an axis, the same backlash compensation is applied to all of them.
- Backlash compensation isn't applied to moves that level the bed after running G32
- Backlash compensation isn't a substitute for good mechanics. In particular, if the machine is a 3D printer then extrusion will continue while the backlash is taken up, which may result in a seam where the direction is changed.

## M450: Report Printer Mode

Supported by RRF 1.20 and later.

### Parameters

- none

### Examples

\

``` cblock
M450
```

### Notes

Printers can be used for different tasks by exchanging the toolhead. Depending on the tool, a different behaviour of some commands can be expected. This command reports the current working mode. Possible responses are:

PrinterMode:FFF

PrinterMode:Laser

PrinterMode:CNC

The default at power up is FFF.

## M451: Select FFF Printer Mode

Supported by RRF 1.20 and later.

### Parameters

- none

### Examples

\

``` cblock
M451
```

### Notes

Switches to Fused Filament Fabrication mode for filament printing.

In RRF 3.7 and later, a G0 or G1 command without an H parameter that commands an absolute move to an unreachable position is an error, as in Laser and CNC mode. Earlier versions limit such a move to the reachable area without a warning.

## M452: Select Laser Device Mode

Supported in RRF 2.01 and later.

RepRapFirmware 3.x

RepRapFirmware 2.x

##### Parameters

- **C"name"** Pin name(s) and optional inversion status, see <a href="/User_manual/RepRapFirmware/Migration_RRF2_to_RRF3#pin-names" class="is-internal-link is-valid-page" target="_blank">Pin Names</a>. A leading '!' character inverts the input or output.
- **Rnnn** The value of the S parameter in G1 commands that corresponds to full laser power, default 255
- **Sn** 0 (default) = laser is off when executing G1 commands that have no S parameter (non-sticky mode), 1 = laser power is sticky across G1 commands (sticky mode)
- **Fnnn** The PWM frequency used to drive the laser - default is 500Hz

##### Example

\

``` cblock
; Duet 3 MB6HC
M452 C"out9" R255 F200 ; Enable Laser mode, on out9, with max intensity being 255, and a PWM frequency of 200

; Duet 3 Mini 5+
M452 C"out6" R255 F200 ; Enable Laser mode, on out6, with max intensity being 255, and a PWM frequency of 200

; Duet 2 example:
M452 C"!exp.heater3" F100 ; laser uses heater3 pin inverted, PWM frequency 100Hz
```

##### Notes

- Switches to laser mode. This mode enables handling of a laser pin and makes sure that the laser is only activated during G1 moves if laser was enabled (using G1 Snn moves) or E is increasing (using <a href="/User_manual/Reference/Gcodes/M571" class="is-internal-link is-valid-page" target="_blank">M571</a>). G0 moves should never enable the laser.
- **Very important!** If you use M452 to put your machine into Laser mode and are upgrading from RepRapFirmware **v2.01 or earlier**, you must replace all S parameters in G0/G1 commands in homing files etc. with H parameters. This is because S is now used to control laser power.
- In laser mode, it is valid in a GCode file to send G0 or G1 on one line, and then just send coordinates on the following lines.
- In 'non-sticky' mode (M452 S0), M3 commands are redundant, as all G1 commands need an S parameter to fire the laser, otherwise it defaults to S0.
- In 'sticky' mode (M452 S1)
  - M3 Snnn, e.g. M3 S255, sets laser power and M5 turns off laser power (sets it to zero), but these do not activate the laser.
  - G1 moves subsequent to an M3 Snnn command will use that setting without needing an S parameter.
  - Alternatively set the laser power with the first G1 Snnn command, and subsequent G1 commands will use that setting, until either an M3 S0, G1 S0 or M5 is sent.
- RRF 3.x includes laser power velocity ramping. RRF 2.x does not.
- In RRF 3.7 and later, a relative G0 or G1 move that would go beyond the axis limits is limited to the axis limits, unless `M564 R0` is used. Earlier versions report an error for such a move in Laser mode. See <a href="/User_manual/Reference/Gcodes/M564" class="is-internal-link is-valid-page" target="_blank">M564</a>.
- See also <a href="/User_manual/Machine_configuration/Configuration_laser" class="is-internal-link is-valid-page" target="_blank">Configuring RepRapFirmware for a laser engraver/cutter</a>.

##### Parameters

- **Pnnn** Logical pin number used to control the laser
- **In** Invert (I1) or don't invert (I0, default) the output polarity
- **Rnnn** The value of the S parameter in G1 and/or M3 commands that corresponds to full laser power, default 255
- **Sn** 0 (default) = laser is off when executing G1 commands that have no S parameter (non-sticky mode), 1 = laser power is sticky across G1 commands (sticky mode)
- **Fnnn** The PWM frequency used to drive the laser - default is 500Hz

##### Examples

\

``` cblock
M452 P3 I1 F100  ; laser uses heater3 pin inverted, PWM frequency 100Hz

M452 P2 R255 F200 ; switch to laser mode using the heater 2 (E1 heater) output pins to control the laser
```

##### Notes

- Switches to laser mode. This mode enables handling of a laser pin and makes sure that the laser is only activated during G1 moves if laser was enabled (using M3 Snn or G1 Snn moves) or E is increasing (using <a href="/User_manual/Reference/Gcodes/M571" class="is-internal-link is-valid-page" target="_blank">M571</a>). G0 moves should never enable the laser.
- **Very important!** If you use M452 to put your machine into Laser mode and are upgrading from RepRapFirmware **v2.01 or earlier**, you must replace all S parameters in G0/G1 commands in homing files etc. with H parameters. This is because S is now used to control laser power.
- In RRF 2.05 and later, M3 Snnn no longer turns on the laser immediately. 'Non-sticky' is the default mode.
- In RRF 2.01 to 2.04, M3/M5 immediately enables/disables the laser. 'Sticky' is the default mode.
- Logical pin numbers for the P parameter are as defined for the M42 and M208 commands. If a heater or fan output is used to control the laser, you must disable the corresponding heater (see M307) or fan (see M106) first.
- RRF 2.x does not support laser power velocity ramping.
- See also <a href="/User_manual/Machine_configuration/Configuration_laser" class="is-internal-link is-valid-page" target="_blank">Configuring RepRapFirmware for a laser engraver/cutter</a>.

## M453: Select CNC Device Mode

Supported by RRF 1.20 and later.

M453 in RepRapFirmware 3.3 and later

M453 in RepRapFirmware 3.2

M453 in RepRapFirmware 3.0 and 3.1.x

M453 in RepRapFirmware 1.x and 2.x

Switches to CNC mode. All other parameters have been removed and moved into M950.

##### Parameters

none

##### Examples

\

``` cblock
; Old code
M453 S0 T1 C"out3" R12000 ; Assign tool 1 to spindle index 0, with PWM pin on out3 and 12000 RPM achieved at full PWM

; New code
M950 R0 C"out3" L12000 ; Create spindle index 0, with PWM pin on out3 and 12000 RPM achieved at full PWM
M563 P1 S"Spindle 1" R0 ; Create tool 1 with spindle 0 and call it "Spindle 1"
M453
```

\

``` cblock
; Old code
M453 S0 T1 C"out3+out4+out5" Q100 ; spindle PWM on out3 pin, on/off on out4, reverse/forward on out5, PWM frequency 100Hz

; New code
M950 R0 C"out3+out4+out5" Q100
M563 P1 S"Spindle 1" R0 ; Create tool 1 with spindle 0 and call it "Spindle 1"
M453
```

##### Parameters

- **Snnn** (optional) Spindle index, defaults to 0. Duet 2 supports 4 spindles max
- **C"aaa+bbb+ccc"** Names of the ports used to drive the spindle motor. "aaa" is the PWM port used to control the speed. "bbb" (optional) is the digital port used to turn the spindle motor on. "ccc" (optional) is the name of the port used to command reverse instead of forward spindle rotation.
- **Rbbb** or **Raaa:bbb** (optional) RPM values that are achieved at zero PWM and at maximum PWM. Used to convert the S parameter in M3 and M4 commands to a PWM value.
- **Qnnn** (optional) The PWM frequency to use
- **Tnnn** (optional) Assign spindle to a tool allowing better control in DWC

##### Examples

\

``` cblock
M453 C"exp.heater3+exp.heater4+exp.heater5" Q100 T1 ; spindle PWM on heater 3 pin, on/off on heater 4, reverse/forward on heater 5, PWM frequency 100Hz
```

##### Parameters

- **Snnn** (optional) Spindle index, defaults to 0. Duet 2 supports 4 spindles max
- **C"fff+rrr"** Names of the ports used to drive the spindle motor in clockwise and counterclockwise directions. Omit the "+rrr" part if the spindle turns clockwise only.
- **Rnnn** Spindle RPM that is achieved at full PWM. Used to convert the S parameter in M3 and M4 commands to a PWM value.
- **Fnnn** (optional) The PWM frequency to use
- **Tnnn** (optional) Assign spindle to a tool allowing better control in DWC

##### Examples

\

``` cblock
M453 C"exp.heater3+exp.heater4" F100 T1 ; spindle forward/reverse on heater 3&4 pins, PWM frequency 100Hz
```

##### Parameters

- **Snnn** (optional) Spindle index, defaults to 0. Duet 2 supports 4 spindles max
- **Pfff:rrr** Logical pin numbers used to drive the spindle motor in clockwise and counterclockwise directions. Omit the ":rrr" part if the spindle turns clockwise only. (Not supported in RRF3, see notes)
- **In** Invert (I1) or don't invert (I0, default) the output polarity. (Not supported in RRF3, see notes)
- **Rnnn** Spindle RPM that is achieved at full PWM. Used to convert the S parameter in M3 and M4 commands to a PWM value.
- **Fnnn** (optional) The PWM frequency to use
- **Tnnn** (optional) Assign spindle to a tool allowing better control in DWC

##### Examples

\

``` cblock
M453 P2 R5000 ; switch to CNC mode using heater 2 (E1 heater) pins to control the spindle motor
```

Logical pin numbers for the P parameters are as defined for the M42 and M208 commands. If you wish to assign a heater or fan output to control the spindle motor as in the above example, you must first disable the corresponding heater (see M307) or fan (see M106).

### Notes

- Switches to CNC mode. In this mode M3/M4/M5 control the pins defined for the milling device. By default, no output is assigned to a spindle motor, so it must be configured.
- In CNC mode, it is valid in a GCode file to send G0 or G1 on one line, and then just send coordinates on the following lines.
- In CNC mode, comments can be enclosed in a **single** pair of parentheses, e.g. `(comment)`. Comments cannot include double or nested parentheses, e.g. `(comment (a bit more comment))`, and they must start and end on the same line. This complies with NIST GCode interpreter guidelines. For example, `G28 (here come the axes to be homed) X Y`
- When using <a href="/User_manual/Reference/Gcode_meta_commands" class="is-internal-link is-valid-page">GCode meta commands</a>, subexpressions may be enclosed in { } or in ( ). However, standard CNC GCode uses ( ) to enclose comments (see note above). So in CNC mode, RepRapFirmware treats ( ) as enclosing subexpressions when they appear inside { } and as enclosing comments when they do not. Therefore, when RepRapFirmware is running in CNC mode, any use of ( ) to enclose a subexpression or function parameter list must be within an expression enclosed in { }.
- In RRF 3.7 and later, a relative G0 or G1 move that would go beyond the axis limits is limited to the axis limits, unless `M564 R0` is used. Earlier versions report an error for such a move in CNC mode. See <a href="/User_manual/Reference/Gcodes/M564" class="is-internal-link is-valid-page" target="_blank">M564</a>.
- See also <a href="/User_manual/Machine_configuration/Configuration_CNC" class="is-internal-link is-valid-page" target="_blank">Configuring RepRapFirmware for a CNC machine</a>.

## M470: Create Directory on SD-Card

### Parameters

- **P"name"** Name of directory to create

### Examples

\

``` cblock
M470 P"/sys/config.d"
```

### Notes

This will create a new directory on the SD card. If not otherwise specified, the default root should be the first/internal SD card.

Supported in RRF \>= 2.03.

## M471: Rename File/Directory on SD-Card

Supported in RRF \>= 2.03.

### Usage

- M471 S"source/name" T"dest/name" D1

### Parameters

- **S"name"** Name of existing file/directory
- **T"name"** New name of file/directory
- **Dnnn** Setting this to 1 will delete any existing file that matches the T parameter value

### Examples

\

``` cblock
M471 S"/sys/config-override.g" T"/sys/config-override.g.bak"
```

### Notes

Rename or move a file or directory. Using the D parameter will delete any existing file with the target name. Renaming or moving across directories is possible, though not from one SD card to another.

## M472: Delete File/Directory on SD-Card

Supported in RRF \>= 3.5.

### Usage

- M472 P"filename"

### Parameters

- **P"name"** Name of file/directory
- **Rnnn** Delete directory recursively (defaults to `0`)

### Examples

\

``` cblock
M472 P"/sys/foobar" R1
```

## M486: Object cancellation

Supported in RRF 3.1 and later.

### Parameters

- **Tnn** Tell the firmware how many objects there are
- **S\[index\]** Inserted in GCode to indicate which object is being printed
- **Ann** Used in conjunction with S parameter, names an object
- **Pnn** Cancel object nn. First object is 0.
- **Unn** Uncancel object nn. First object is 0.
- **C** Cancel current object

### Examples

\

``` cblock
M486 T12               ; Total of 12 objects (otherwise the firmware must count)
M486 S3                ; Indicate that the 4th object is starting now
M486 S3 A"cube copy 3" ; Indicate that the 4th object is starting now and name it
M486 S-1               ; Indicate a non-object, purge tower, or other global feature
M486 P10               ; Cancel object with index 10 (the 11th object)
M486 U2                ; Un-cancel object with index 2 (the 3rd object)
M486 C                 ; Cancel the current object (use with care!)
M486                   ; List the objects on the build plate
```

### Description

This provides an interface to identify objects on the print bed and cancel them. Basic usage: Use **M486 Tnn** to tell the firmware how many objects there are, so it can provide an LCD interface. (Otherwise the firmware counts them up in the first layer.) In every layer of your GCode, preface each object's layer slice with **M486 S\[index\]** to indicate which object is being printed. The index should be zero-based. To cancel the first object, use **M486 P0**; to cancel the 5th object use **M486 P4**; and so on. The "current" object is cancelled with **M486 C**.

GCodes associated with the cancelled objects are no longer printed. Firmware supports this feature by ignoring G0-G3/G5 moves in XYZ while updating F and keeping the E coordinate up-to-date without extruding.

Slicers should number purge towers and other global features with a negative index (or other flag) to distinguish them from regular print objects, since it is important to preserve colour changes, purge towers, and brims.

In RepRapFirmware, if the GCode file being printed contains object label comments (e.g. using the "Label objects" option in PrusaSlicer) then it is not necessary to use M486 S commands to indicate which object is being printed. Objects on the build plate will be numbered from 0 in the order in which their labels first appear in the file.

If you do use M486 S commands in the GCode file instead of object label comments, then RepRapFirmware provides an optional A parameter to the M486 S command to allow objects to be named. The name of each object need only be specified once.

For the benefit of Duet Web Control and other user interfaces, the list of objects on the build plate known to RRF may also be retrieved from the object model using M409, including their names (if available) and approximate locations.

## M500: Store parameters

Implemented in RepRapFirmware 1.17 and later.

### Parameters

- **Pnn** or **Pnn:nn** Stores additional parameters. P31 stores G31 Probe status parameters; P10 stores G10/M568 tool offsets.

### Examples

\

``` cblock
M500
M500 P31
M500 P10
M500 P10:31
```

### Description

Save current parameters to the sys/config-override.g on the SD card, similar to other firmware's storing to EEPROM. The parameters stored are:

- M665 and M666 kinematics calibration parameters, depending on selected kinematics. Calibration parameters for LinearDelta, RotaryDelta and Hangprinter are saved.
- M307 heater model parameters for all heaters.
- M208 axis limits for any axis whose values were found by probing or endstops. Applies to Z max for LinearDelta and RotaryDelta if auto calibration was used, and to any axis limits probed using G1 H3 (or G1 S3 in RRF 2.x and earlier) moves.
- G10 workplace offsets of all workplaces
- Any tool offsets that were established by probing, or all tool offsets if parameter P10 is used
- If parameter P31 is used, the G31 parameters of each Z probe
- If parameter P68 is used, the current G68 rotation parameters (RRF 3.6.1 and later)

Ensure that M501 is at the end of config.g in order for the values in config-override.g to be loaded on startup. If config.g did not run M501, M500 still writes the file and then reports a warning.

## M501: Read stored parameters

### Parameters

- None

### Examples

\

``` cblock
M501
```

### Description

Set the active parameters to those stored in sys/config-override.g on the SD card. This command should be included near the end of the config.g file so that the stored parameters will be loaded at startup. It can also be used to revert parameters to the values stored in config-override.g after experimenting with them.

## M502: Revert stored parameters

### Examples

\

``` cblock
M502
```

### Description

This sets all machine parameters to the values defined in config.g, ignoring the config-override.g file so that any changes that were saved by M500 are not applied. It does this by running config.g but ignoring any M501 commands that it contains.

M502 does not clear or reset the config-override.g file, so the next time the machine is started, the values that were saved by M500 will once again be applied. If you want to cancel the changes saved by M500 permanently, you can run M502 and then M500.

## M503: Print settings

### Examples

\

``` cblock
M503
```

### Description

This command asks the firmware to reply with the current print settings stored in sys/config.g. The reply output includes the GCode commands to produce each setting. For example, the Steps Per Unit values are displayed as an M92 command.

### Notes

The output may be truncated if it is too long. M503 does **not** include values stored in config-override.g.

## M505: Set configuration file folder

### Parameters

- **P"name"** The folder name, default path is the existing sys path if a relative path is given

### Examples

\

``` cblock
M505 P"experimental" ; change config file path from /sys/ to /sys/experimental/
M505                 ; report the current sys files path
```

### Description

If the specified folder does not exist, an error message is returned. Otherwise, files that would normally be fetched from `/sys/` (for example, homing files and system macro files in RepRapFirmware) are subsequently fetched from the specified folder instead. Any such files that are already being executed will continue to run to completion.

This command can be used to allow multiple configurations to be maintained easily. In RepRapFirmware the file `/sys/config.g` can contain just these two lines:\
\

``` cblock
M505 P"config1"
M98 P"config.g"
```

The first line changes the config file folder to `/sys/config1` and the second one executes file `config.g` in that folder. To select an alternative configuration, only the first line needs to be edited.

## M505.1: Set HTTP server root folder

*This command is TEMPORARY and intended for development use only. It will be removed when per-user HTTP folders are implemented.*

### Parameters

- **P"name"** The folder name to use, default path is the existing HTTP root folder if a relative path is given

### Examples

\

``` cblock
M505.1 P"mcui"    ; change HTTP server root folder from "0:/www" to "0:/www/mcui"
M505.1 P"0:/mcui" ; change HTTP server root folder to "0:/mcui"
M505.1            ; report the current HTTP server root folder
```

### Description

If the specified folder does not exist, an error message is returned. Otherwise, the root folder of the HTTP server is changed from its previous value (default `0:/www`) to the specified folder.

## M540: Set MAC address

### Parameters

- **Innn** (Optional) Number of the network interface to manage (defaults to 0)
- **Pnnn** The MAC address

### Examples

\

``` cblock
M540 PDE:AD:BE:EF:CA:FE
```

### Description

Sets the <a href="http://en.wikipedia.org/wiki/MAC_address" class="is-external-link" target="_blank" rel="noreferrer">MAC address</a> of the printer. This should be done before any other network commands. The MAC address is six one-byte hexadecimal numbers separated by colons. Only works on Ethernet-equipped Duet mainboards, in standalone mode (i.e. not Duets with WiFi or Duet boards with SBC).

### Notes

- On WiFi-equipped Duet boards (Duet 3 Mini 5+ WiFi and Duet 2 WiFi) the MAC address is unique and set on the WiFi module, so this command has no effect.
- The default MAC address on Ethernet-equipped Duet boards is generated from the unique processor ID so there is normally no need to change it.
- All devices running on the same network should have different MAC addresses. For your printers, changing the last digit is sufficient.
- In SBC mode, this command should be in dsf-config.g, NOT config.g.
- In standalone mode in RRF 3.7 and later, the P parameter may also be a string expression.
- If no 'P' field is specified, this reports the MAC address.

## M550: Set Name

### Parameters

- **P"nnn"** Machine name

### Examples

\

``` cblock
M550 P"Godzilla"
```

### Description

Sets the name of the printer to (in the case of the above example) Godzilla. The name can be any string of printable characters except ';', which still means start comment. The name shows at the top of the DWC page.

The machine name is also used to allow local network discovery using **mDNS local network discovery**. Rather than remembering the IP address of the printer to connect to, or having to find it if assigned by DHCP (mDNS works both with fixed IP address and DHCP), you can use its name. Using the example name above, in your browser connect to the DWC with `http://Godzilla.local`.

### Notes

- Quotation marks around the machine name are recommended but not mandatory.
- In SBC mode, this command should be in dsf-config.g, NOT config.g.
- Using the machine name to access the machine on the network relies on mDNS. This needs to be supported on the device trying to connect. See a longer description about <a href="/User_manual/Machine_configuration/Networking#a-note-about-mdns-local-network-discovery" class="is-internal-link is-valid-page" target="_blank">mDNS support here</a>.
- The machine name is also used as the NetBIOS name, which can help to identify the Duet on a network. This is supported on Duet 2 WiFi, on the Ethernet and WiFi interfaces of Duet 3 boards and on legacy Duet 0.6/0.85.
- RRF makes the mDNS and NetBIOS name from the machine name by converting it to lower case and leaving out any character that is not a letter, a digit, '-' or '\_'.
- Both the mDNS and NetBIOS name are limited to 15 characters. If you use a longer name, the mDNS name will be the first 15 characters. For example, if the Duet name is "3DPrinterWithVeryLongName", you should still be able to connect to "3DPrinterWithVe.local".

## M551: Set Password

### Parameters

- **P"nnn"** Password

### Examples

\

``` cblock
M551 P"my-very-secret-word"
```

### Notes

- The code 'P' is not part of the password.
- Note that as this is stored (on the SD card) and sent (over the network) unencrypted, it does not (nor is it intended to) offer any security. But on machines that are (say) on a network, it might prevent idle messing about.
- The password can contain any printable characters except ';', which still means start comment.
- If the specified password differs from the default one (i.e. reprap), the user will be asked to enter it when a connection is established.
- Quotation marks around the password are recommended but not mandatory.

## M552: Set IP address, enable/disable network interface

WiFi interfaces (Duet 2/3 WiFi)

Ethernet interfaces (Duet 2/3 Ethernet)

##### Parameters

- **Innn** (Optional) Number of the network interface to manage (defaults to 0). Only needed if the board supports more than one network interface, such as Duet 3 MB6HC revision 1.02 or later with the optional WiFi interface. On that board, I0 is the Ethernet interface and I1 is the WiFi interface.
- **P"ssid"** (optional, RepRapFirmware 1.20 and later) SSID of network to connect to. The SSID and password must already have been registered using M587. If this parameter is not present, the WiFi will try to connect to the strongest network that is broadcasting its SSID and whose SSID has been registered using M587.
- **Snnn** 0 = disable networking, 1 = enable networking as a client, 2 = enable networking as an access point, -1 = disable WiFi module
- **Tn** (RRF 3.7 and later, only together with S) 1 = enable TLS support, 0 = no TLS (default), -1 = delete the certificate and key stored on the WiFi module, then start without TLS. TLS needs an ESP32-based WiFi module running WiFi firmware 2.4.0 or later.

##### Examples

\

``` cblock
M552 S1 P"MyNetwork"
```

Enables networking as a client, and joins the network with the SSID 'MyNetwork', using the parameters (password, IP/gateway address, netmask) configured in <a href="/User_manual/Reference/Gcodes/M587" class="is-internal-link is-valid-page" target="_blank">M587</a>.

##### Notes

- Also works with the WiFi interface on an attached SBC. See M587 for configuration limitations.
- On a WiFi interface, the IP address, gateway and netmask are set in the M587 command for each remembered network. M553 and M554 do not apply to WiFi interfaces.
- In RRF 3.7 and later in standalone mode, HTTP is not enabled by default, so Duet Web Control cannot connect until it is enabled. Add `M586 P0 S1` to config.g, or `M586 I1 P0 S1` for the optional WiFi interface on a Duet 3 MB6HC. See <a href="/User_manual/Reference/Gcodes/M586" class="is-internal-link is-valid-page" target="_blank">M586</a>.
- On each `M552 T1 S1`, if `server.crt` and `server.key` are both present in `/sys` on the SD card, the WiFi module imports them into its own flash and then deletes the SD card copies. See <a href="https://github.com/Duet3D/RepRapFirmware/blob/3.7-dev/HTTPS%20setup.md" class="is-external-link" target="_blank" rel="noreferrer">HTTPS setup</a> for creating them.
- The TLS setting is not remembered after a restart, so keep `T1` on the M552 line in config.g. An `M552 S1` without `T1` clears the TLS setting. It does not restart an interface that is already running, but a later `M586 ... T1` does not start HTTPS, FTPS or TelnetS until `M552 T1 S1` is sent. If the interface was started without `T1` while a TLS protocol was already enabled with `M586 ... T1`, send `M552 S0` before `M552 T1 S1`. Otherwise the TLS protocols stay unreachable although `M586` reports them as enabled.
- `M552 T1` only enables TLS support. Use `M586 ... T1` to enable HTTPS, FTPS or TelnetS.
- In SBC mode, sending this command makes a persistent change. It does not need to be added to dsf-config.g. It should NOT be included in config.g.

##### Parameters

- **Innn** (Optional) Number of the network interface to manage (defaults to 0).
- **Pnnn** IP address, 0.0.0.0 means acquire an IP address using DHCP
- **Snnn** 0 = disable networking, 1 = enable networking
- **Tn** (RRF 3.7 and later, standalone mode only, only together with S) 1 = enable TLS support and load `server.crt` and `server.key` from `/sys` on the SD card, 0 = no TLS (default), -1 = securely delete `/sys/server.crt` and `/sys/server.key`, then start without TLS. T-1 is only acted on while config.g is running at start-up.

##### Examples

**Duet 3 in standalone mode:**\
\

``` cblock
M552 S1 P192.168.1.14
```

Sets the IP address of the machine to (in this case) 192.168.1.14. If the S parameter is not present then the enable/disable state of the network interface is not changed.

**Duet 3 in SBC mode:**\
\

``` cblock
M552 I1 S1 P0.0.0.0 ; set the second interface on the SBC to use DHCP and enable it.
```

The I1 setting here specifies the second network interface on the SBC. This uses the <a href="https://github.com/Duet3D/DuetSoftwareFramework/tree/v3.3-dev/src/DuetPiManagementPlugin#readme" class="is-external-link" target="_blank" rel="noreferrer">DuetPi Management Plugin</a> (installed by default from RRF 3.3 onwards) to set the address on the SBC. To determine which interface is which on the SBC, the object model explorer can be used to see the current settings of each interface.

##### Notes

- M552 with no parameters reports the current network state and IP address.
- In RRF 3.7 and later in standalone mode, HTTP is not enabled by default, so Duet Web Control cannot connect until it is enabled. Add `M586 P0 S1` to config.g. See <a href="/User_manual/Reference/Gcodes/M586" class="is-internal-link is-valid-page" target="_blank">M586</a>.
- The first `M552 S1` after start-up sets the TLS setting of an Ethernet interface. A later `M552 T1 S1` does not enable TLS, even after `M552 S0`. To change the TLS setting, edit config.g and restart the Duet.
- The TLS setting is not remembered after a restart, so keep `T1` on the M552 line in config.g.
- `M552 T1` only enables TLS support. Use `M586 ... T1` to enable HTTPS, FTPS or TelnetS. See <a href="https://github.com/Duet3D/RepRapFirmware/blob/3.7-dev/HTTPS%20setup.md" class="is-external-link" target="_blank" rel="noreferrer">HTTPS setup</a> for full instructions.
- Note there is a bug with all Chromium browsers that prevents large transfers working over TLS to memory-constrained devices - **use Firefox**.
- In standalone mode in RRF 3.7 and later, the P parameter may also be a string expression.
- In SBC mode, sending this command makes a persistent change. It does not need to be added to dsf-config.g. It should NOT be included in config.g.

## M553: Set Netmask

### Parameters

- **Innn** (Optional, SBC mode only) Number of the network interface to manage (defaults to 0). In standalone mode this parameter is ignored.
- **Pnnn** Net mask

### Examples

\

``` cblock
M553 P255.255.255.0
```

Sets the network mask of the RepRap machine to (in this case) 255.255.255.0.

### Notes

- In standalone mode, M553 sets the netmask of the Ethernet interface only. It has no effect on a WiFi interface, including the optional WiFi interface on a Duet 3 MB6HC. For a WiFi network, set the netmask with the K parameter of <a href="/User_manual/Reference/Gcodes/M587" class="is-internal-link is-valid-page" target="_blank">M587</a>.
- In SBC mode, sending this command makes a persistent change. It does not need to be added to dsf-config.g. It should NOT be included in config.g.
- A restart may be required before the new network mask is used.
- If no 'P' field is specified, this echoes the network mask set by M553. In standalone mode this is the Ethernet setting, not the netmask in use by a WiFi interface or a netmask obtained by DHCP.
- In standalone mode in RRF 3.7 and later, the P parameter may also be a string expression.

## M554: Set Gateway and/or DNS server

### Parameters

- **Innn** (Optional, SBC mode only) Number of the network interface to manage (defaults to 0). In standalone mode this parameter is ignored.
- **Pnnn** Gateway
- **Snnn** (Optional) DNS server (only supported by DSF 3.3 with DuetPi system config plugin)

### Examples

\

``` cblock
M554 P192.168.1.1
```

Sets the Gateway IP address of the RepRap machine to (in this case) 192.168.1.1.

### Notes

- In standalone mode, M554 sets the gateway of the Ethernet interface only. It has no effect on a WiFi interface, including the optional WiFi interface on a Duet 3 MB6HC. For a WiFi network, set the gateway with the J parameter of <a href="/User_manual/Reference/Gcodes/M587" class="is-internal-link is-valid-page" target="_blank">M587</a>.
- In SBC mode, sending this command makes a persistent change. It does not need to be added to dsf-config.g. It should NOT be included in config.g. Also make sure to set a static IP address *before* trying to set a static gateway or DNS server.
- A restart may be required before the new gateway IP address is used.
- If no 'P' field is specified, this echoes the gateway IP address set by M554. In standalone mode this is the Ethernet setting, not the gateway in use by a WiFi interface or a gateway obtained by DHCP.
- In standalone mode in RRF 3.7 and later, the P parameter may also be a string expression.

## M555: Set compatibility

### Parameters

- **Pnnn** Emulation type

### Examples

\

``` cblock
M555 P1
```

### Description

Set the firmware to a mode where its input and (especially) output behaves similarly to other established firmware. The mode applies only to the input channel that sends the command. The value of the 'P' argument is:

| value | Firmware                                   |
|:------|:-------------------------------------------|
| 0     | RepRap_Firmware                            |
| 1     | RepRap_Firmware                            |
| 2     | Marlin                                     |
| 3     | Teacup (replies end with "ok", as for 2)   |
| 4     | Sprinter (replies end with "ok", as for 2) |
| 5     | Repetier (replies end with "ok", as for 2) |
| 6     | nanoDLP (RRF 2.02 and later)               |

## M556: Axis skew compensation

### Parameters

- **Snnn** Height of the measured distances
- **Xnnn** Deviation in X direction, or skew factor when S=1
- **Ynnn** Deviation in Y direction, or skew factor when S=1
- **Znnn** Deviation in Z direction, or skew factor when S=1
- **Pnnn** Apply XY compensation to Y axis instead of X (defaults to 0, requires RRF 3.2 or newer)

### Examples

\

``` cblock
M556 S100 X0.7 Y-0.2 Z0.6
M556 ; reports the axis compensation in use
Axis compensations - XY: 0.00700, YZ: -0.00200, ZX: 0.00600
```

### Description

This tells software the tangents of the angles between the axes of the machine obtained by printing then measuring a test part. When used without parameters, reports the axis skew compensation factors in use.

### Notes

- The S parameter is the length of a triangle along each axis in mm.
- The X, Y and Z figures are the number of millimetres of the short side of the triangle that represents how out of true a pair of axes is. The X figure is the error between X and Y, the Y figure is the error between Y and Z, and the Z figure is the error between X and Z. Positive values indicate that the angle between the axis pair is obtuse, negative acute.
- If you have calculated the skew factor by other means, use S1 in M556 and the XYZ parameters are the skew factors.
- Printable parts for calibrating the deviation from orthogonality can be found on the <a href="https://github.com/reprappro/RepRapFirmware/tree/master/STL" class="is-external-link" target="_blank" rel="noreferrer">RepRapPro GitHub repository</a>.
- For an explanation of the measuring process and alternative methods, see <a href="/User_manual/Tuning/Orthogonal_axis_compensation" class="is-internal-link is-valid-page" target="_blank">Orthogonal axis compensation with M556</a>.

## M557: Set Z probe point or define probing grid

Define G29 probe grid

Define G32 probe points

##### Parameters

- **Xaaa:bbb** Minimum and maximum X coordinates to probe
- **Yaaa:bbb** Minimum and maximum Y coordinates to probe
- **X,Y,U,V,W,A,B,C...aaa:bbb** Minimum and maximum coordinates of an arbitrary axis (except Z) to probe (RRF \>=3.3)
- **Raaa** Radius to probe
- **Saaa** Probe point spacing (RepRapFirmware 1.19 and later also support **Saaa:bbb**)
- **Pnn** or **Pxx:yy** (RRF 2.02 and later) Number of points to probe in the X and Y axis directions (alternative to specifying the probe point spacing)

All values in mm.

##### Examples

\

``` cblock
M557 X0:200 Y0:220 S20
M557 X0:100 Y0:120 S50:60
M557 R150 S15
```

##### Description

Defines the grid for <a href="/User_manual/Reference/Gcodes/G29" class="is-internal-link is-valid-page" target="_blank">G29 Mesh Bed probing</a>.

##### Notes

- In RRF 3.3 and later, it is possible to use an arbitrary axis pair for probing, e.g. X-A or U-C. When using **Raaa** to define a radius this will default to X-Y.
- For Cartesian printers, specify minimum and maximum X and Y values to probe and the probing interval. For Delta printers, specify the probing radius. If you define both, the probing area will be the intersection of the rectangular area and the circle.
- See <a href="/User_manual/RepRapFirmware/RepRapFirmware_overview#firmware-configuration-limits" class="is-internal-link is-valid-page">Firmware configuration limits</a> for the number of probe points each Duet board and firmware version supports. Can be 961 (31x31 grid) or 441 (21x21 grid). In RRF 1.x - 121 on the Duet 06/085 (enough for an 11x11 grid).

##### Parameters

Deprecated and not supported in firmware 1.18 and later. Cartesian/CoreXY printers only.

- **Pnnn** Probe point number
- **Xnnn** X coordinate
- **Ynnn** Y coordinate

##### Examples

\

``` cblock
M557 P1 X30 Y40.5
```

##### Description

Defines the points for G32 bed probing. The P value is the index of the point (indices start at 0) and the X and Y values are the position to move extruder 0 to to probe the bed. An implementation should allow a minimum of three points (P0, P1 and P2). This just records the point coordinates; it does not actually do the probing. See <a href="/User_manual/Reference/Gcodes/G32" class="is-internal-link is-valid-page" target="_blank">G32</a>. Defining the probe points in this way is deprecated in RepRapFirmware; you should define them in a bed.g file instead.

## M558: Create or modify probe

RepRapFirmware 3.x

RepRapFirmware 2.x and earlier

##### Parameters

- **Knnn** Sets/selects probe number. If there is no K parameter then 0 is used. You can ignore this parameter if you have only one probe.
- **Pnnn** Probe type
- **C"name"** Specifies the input pin and the optional modulation pin. This parameter is mandatory, except for probe type 0 (manual probing) and 10 (Z motor stall detection).
- **Hnnn** or **Hnnn:nnn** Dive height (mm). The height above the trigger height from which probing starts. The second dive height is supported in RRF 3.5.1 and later, see notes below.
- **Fnnn** or **Fnnn:nnn** or **Fnnn:nnn:nnn** Feedrate (i.e. probing speed, mm/min). Initial fast probe followed by probing at second speed is supported in RRF 3.3 and later. Third speed for scanning Z probe is supported in RRF 3.5.0 and later.
- **Tnnn** Travel speed to and between probe points (mm/min). This is also the Z lift speed after probing. The corresponding axis speed limits set by M203 will be used instead if they are lower.
- **Rnnn** Z probe recovery time before the probing move is started, default zero (seconds). This is to allow the probe to settle after executing a travel move to the coordinates to probe.
- **Annn** Maximum number of times to probe each point, default 1. Maximum, as of RRF 2.03, is 31.
- **Snnn** Tolerance when probing multiple times, default 0.03mm
- **Bn** If 1, turn off all heaters while probing, default (B0) leaves heaters on.
- **Vnnn** Load cell scale in grams per count. Mandatory for probe type 12, not permitted for other probe types. The sign is part of the calibration: use a negative value if the raw reading falls as the force on the cell increases. Inverting the load cell input with the ! character in the C parameter is not supported; use the sign of V instead. Supported in RRF 3.7 and later.
- **Ulll:hhh** Safe window for the load cell preload in grams, for probe type 12 only. Two values in ascending order. Before each probing move the firmware tares the load cell and checks the preload measured at that moment against this window; if it is outside, for example because no tool is locked or the cell is faulty, probing is refused. Two equal values (e.g. U0:0) disable the check. The window is best derived from the same calibration that produces the V scale, for example by bracketing the measured tool locking force. Supported in RRF 3.7 and later.

##### Order dependency

M558 must come before G31.

##### Examples

\

``` cblock
M558 P8 C"io3.in" H5 F120 T3000  ; probe connected to io3.in pin

M558 P8 C"io2.in" H5 F120 T3000  ; probe connected to io2.in pin

; BLTouch on Duet 3 Mini 5+
M950 S0 C"io3.out" ; servo/GPIO 0 is io3.out pin
M558 P9 C"io3.in" H5 F500:120 T3000 ; BLTouch connected to io3.in pin
...
M280 P0 S10 ; send control signal to BLTouch through servo/GPIO 0

; BLTouch on Duet WiFi
M950 S0 C"exp.heater3" ; create servo/GPIO 0 on heater 3 pin on expansion connector
M558 P9 C"^zprobe.in" H5 F120 T3000  ; BLTouch connected to Z probe IN pin
...
M280 P0 S10 ; send control signal to BLTouch through servo/GPIO 0

; For the Duet Smart Effector on Duet 2
M558 P8 C"zprobe.in+zprobe.mod" R0.4 F1200 ; zprobe.mod is the programming pin for M672
```

##### Notes

A probe may be a switch, an IR proximity sensor, or some other device. The **P** parameter selects which type to use:

- P0 indicates that no probe is present. Whenever Z probing is commanded, you will be prompted to jog the Z axis until the nozzle is just touching the bed and then signal completion.
- P1 specifies an unmodulated or smart IR probe, or any other probe type that emulates one (probe output is an analog signal that rises with decreasing nozzle height above the bed). If there is a control signal to the probe, it is driven high when the probe type is P1.
- P2 specifies a simple modulated IR probe, where the modulation is commanded directly by the main board firmware using the control signal to the probe. (*deprecated from RRF 3.7.0*)
- P3 is similar to P1 but drives the control signal to the probe low. This may be used to switch between different Z probes. (*Not supported from RRF 3.7.0 onward*)
- P5 selects a switch by default (normally closed) for bed probing between the In and Gnd pins of the IO connector (Duet 3) or Z-probe connector (Duet 2). (*deprecated from RRF 3.7.0 - use P8*)
- P8 is as P5 but is unfiltered, for faster response time.
- P9 is as P5 but for a BLTouch probe that needs to be retracted and redeployed between probe points.
- P10 means use Z motor stall detection as the probe trigger.
- P11 means a scanning Z probe with an analog output (supported from RRF 3.5.0). Such probes must be calibrated before use (see M558.1).
- P12 means a load cell probe, which triggers on the force measured when the nozzle touches the bed (supported from RRF 3.7). Such probes must be given the scale in grams per count using the V parameter. The firmware tares the load cell automatically when the probe is created and again at the start of each probing move, and refuses to start a probing move if the reading is invalid (exactly zero, indicating a dead or saturated cell); this check is always active, whether or not the U parameter is used. Between probing moves the baseline additionally tracks slow drift such as thermal changes, so the reported force stays near zero while the probe is idle; the baseline is frozen for the duration of each probing move (RRF 3.7.0 and later).

Probe types 4, 6 and 7 (used in RRF 2.x) are not supported in RRF 3.x. Instead, use type 8 (unfiltered digital) and use the C parameter to specify the input.

Probes connected to Duet 3 expansion or tool boards are limited to types 8 and 9. Firmware 3.5 and later also support type 11, and firmware 3.7 and later also support types 1 and 12. Type 12 is only supported on expansion and tool boards.

In RRF 3.7 and later, when a probe on a CAN-connected board stops Z motors that are also on CAN-connected boards, the firmware compensates for the delay in sending the trigger message over CAN. The nozzle stops a little further from the bed than in earlier versions. If you use this arrangement, you may need to increase the trigger height set by G31 a little after upgrading to RRF 3.7.

Only one Type 2 probe can be configured, and if using Duet 3 then it must be connected to the Duet 3 main board, not to a CAN-connected expansion or tool board.

Probe types 1, 2 and 5 on the main board can only be used for probe 0 (K0).

M558 with P parameter deletes the existing probe with that K number (if any) and creates a new probe. This resets the G31 values for that probe to default values.

The **C** parameter specifies the input pin and the optional modulation pin. See <a href="/User_manual/RepRapFirmware/Migration_RRF2_to_RRF3#pin-names" class="is-internal-link is-valid-page" target="_blank">Pin names</a> for a list of available pins and their names to use. Invert the input by prefixing the input pin with the `!` character, when using an NPN output inductive or capacitive sensor or using an NO switch (not recommended, use an NC switch instead). The pullup resistor on the Z probe input is disabled by default. Enable it by prefixing the input pin (C parameter) with the `^` character. Enable the pullup resistor with `^` if using Duet 2, running RRF3, using the Z probe input pin, and the probe type is a switch or BLTouch.

The **H** parameter:

- Defines the dive height when Z probing, which is the height above the trigger height from which probing starts.
- The default is 3mm or 5mm depending on firmware version. You may wish to increase it during initial calibration.
- When using mesh bed compensation or running G30 commands with specified XY coordinates (for example from the bed.g file), the firmware moves the Z probe to this height above where it expects the bed to be before commencing probing. If the Z axis has been homed, the probing move ends at (M208 Z minimum - first dive height + trigger height), so with a Z minimum of 0 the maximum depth of probing is twice the dive height. The probing move is not limited by the M208 Z minimum.
- A large dive height will tolerate a very uneven bed or poor calibration. A small dive height will make probing faster, because the Z probe has less distance to travel before reaching the bed.
- From RRF 3.5.1, the H parameter supports two dive heights. When probing multiple times at the same point, the second and subsequent probes use the second dive height and it is calculated relative to the height at which the probe last triggered. The idea is to speed up probing if you make the second dive height smaller than the first.

The **F** parameter:

- With a single value for the **F** parameter, this defines the probing feedrate (i.e. probing speed), in mm/min.
- From RRF 3.3 you can provide two **F** parameters instead of one, where the second is lower than the first, for example F1000:500. When doing a plain G30 command, an additional probe will be done using the first speed to establish the approximate bed position, before one or more additional probes are done using the second speed. The first speed will not be used when probing at a defined point or when mesh bed probing.
- From RRF 3.5.0 the **F** parameter can take up to three values. The third value is the scanning speed for scanning Z probes, and is only used by them, and is only reported by M558 for scanning Z probes. If a scanning Z probe is used as an ordinary Z probe with G30 (which is supported in 3.5.0) then the first two speeds given in the F parameter will be used, as usual.

The **A** and **S** parameters control multiple probing. Probing is repeated until two consecutive probe attempts produce results that differ by no more than the S parameter; then the average of those two results is used. For example, S-1 would force averaging. However, if the number of attempts specified by the A parameter is reached without getting two consecutive results within tolerance of each other, no further probe attempts are made and the average result of all the attempts is used.

Related commands: <a href="/User_manual/Reference/Gcodes/G29" class="is-internal-link is-valid-page" target="_blank">G29</a>, <a href="/User_manual/Reference/Gcodes/G30" class="is-internal-link is-valid-page" target="_blank">G30</a>, <a href="/User_manual/Reference/Gcodes/G31" class="is-internal-link is-valid-page" target="_blank">G31</a>, <a href="/User_manual/Reference/Gcodes/G32" class="is-internal-link is-valid-page" target="_blank">G32</a>, <a href="/User_manual/Reference/Gcodes/M401" class="is-internal-link is-valid-page" target="_blank">M401</a>, <a href="/User_manual/Reference/Gcodes/M402" class="is-internal-link is-valid-page" target="_blank">M402</a>.

See also: <a href="/User_manual/Connecting_hardware/Z_probe_choosing" class="is-internal-link is-valid-page" target="_blank">Choosing a Z probe</a>, <a href="/User_manual/Connecting_hardware/Z_probe_connecting" class="is-internal-link is-valid-page" target="_blank">Connecting a Z probe</a>

##### Parameters

- **Pnnn** Z probe type
- **Fnnn** Feedrate (i.e. probing speed, mm/min)
- **Hnnn** Dive height (mm). When using mesh bed compensation or running G30 commands with specified XY coordinates (for example from the bed.g file), the firmware moves the Z probe to this height above where it expects the bed to be before commencing probing. The maximum depth of probing from this position is twice the dive height. A large dive height will tolerate a very uneven bed or poor calibration. A small dive height will make probing faster, because the Z probe has less distance to travel before reaching the bed. Default value if omitted is 5mm.
- **Innn** Invert (I1) or do not invert (I0, default) the Z probe reading (RepRapFirmware 1.16 - 2.x, not 3.x)
- **Rnnn** Z probe recovery time before the probing move is started, default zero (seconds) (RepRapFirmware 1.17 and later). This is to allow the probe to settle after executing a travel move to the coordinates to probe.
- **Tnnn** Travel speed to and between probe points (mm/min). This is also the Z lift speed after probing. The corresponding axis speed limits set by M203 will be used instead if they are lower.
- **Annn** Maximum number of times to probe each point, default 1. Maximum, as of 2.03, is 31. Setting the M558 A parameter to anything \>31 sets it to 0 instead of to 31.
- **Snnn** Tolerance when probing multiple times, default 0.03mm
- **Bn** If 1, turn off all heaters while probing, default (B0) leaves heaters on. (RepRapFirmware 1.21 and later)
- **Cn** Endstop input number when the probe type is P4, default 3 (RepRapFirmware 2.02/1.23 and later)

**Obsolete parameters**

- **Xnnn** If nonzero, use probe for homing X axis (RRF 1.19 and earlier)
- **Ynnn** If nonzero, use probe for homing Y axis (RRF 1.19 and earlier)
- **Znnn** If nonzero, use probe for homing Z axis (RRF 1.19 and earlier)

##### Order dependency

M558 must come before any G31 command for the same probe.

##### Examples

\

``` cblock
M558 P1 X1 Y0 Z1 F500 T5000 H3 ; probe is used for homing X and Z axes (RRF 1.19 and earlier)

M558 P4 H5 F120 T3000  ; probe connected to E0 endstop input

M558 P7 H5 F120 T3000  ; probe connected to Z endstop input

; BLTouch on Duet Maestro
M558 P9 H5 F120 T3000  ; BLTouch connected to Z probe IN pin
...
M280 P64 S10 ; send control signal to BLTouch through Z probe MOD pin

; BLTouch on Duet WiFi
M558 P9 H5 F120 T3000  ; BLTouch connected to Z probe IN pin
M307 H3 A-1 C-1 D-1 ; free up heater 3 to use as BLTouch servo pin
...
M280 P3 S10 I1 ; send control signal to BLTouch through heater 3 pin
```

##### Notes

A probe may be a switch, an IR proximity sensor, or some other device. The **P** parameter selects which to use:

- P0 indicates that no probe is present. Whenever Z probing is commanded, you will be prompted to jog the Z axis until the nozzle is just touching the bed and then signal completion.
- P1 specifies an unmodulated or smart IR probe, or any other probe type that emulates one (probe output is an analog signal that rises with decreasing nozzle height above the bed). If there is a control signal to the probe, it is driven high when the probe type is P1.
- P2 specifies a simple modulated IR probe, where the modulation is commanded directly by the main board firmware using the control signal to the probe.
- P3 is similar to P1 but drives the control signal to the probe low. This may be used to switch between different Z probes.
- P4 selects a switch for bed probing. In recent firmware versions the C parameter specifies the endstop input number, default 3 (on the Duets this is the E0 endstop input).
- P5 (from RepRapFirmware 1.14) selects a switch by default (normally closed) for bed probing between the In and Gnd pins of the Z-probe connector (Duet 0.8.5 and Duet 2 WiFi).
- P6 is as P4 but the switch is connected to an alternative connector (on the Duet series, the E1 endstop connector). Deprecated in recent firmware versions, use P4 C4 instead.
- P7 (from RepRapFirmware 1.20) selects a switch (by default normally closed) connected to the Z endstop input. Deprecated in recent firmware versions, use P4 C2 instead.
- P8 (from RepRapFirmware 1.20) is as P5 but is unfiltered, for faster response time.
- P9 (from RepRapFirmware 1.21) is as P5 but for a BLTouch probe that needs to be retracted and redeployed between probe points.
- P10 means use Z motor stall detection as the Z probe trigger.

The **H** parameter defines the Z probe dive height, which is the height above the trigger height from which probing starts. The default is 3mm or 5mm depending on firmware version. You may wish to increase it during initial calibration.

The **A** and **S** parameters control multiple probing. Probing is repeated until two consecutive probe attempts produce results that differ by no more than the S parameter; then the average of those two results is used. For example, S-1 would force averaging. However, if the number of attempts specified by the A parameter is reached without getting two consecutive results within tolerance of each other, no further probe attempts are made and the average result of all the attempts is used.

In RepRapFirmware versions 1.19 and earlier, the **X**, **Y** and **Z** parameters specify whether each axis uses the Z probe as a substitute homing switch or not. If the parameter is nonzero, the Z probe is used for homing that axis. If the parameter is zero, the endstop switch for that axis is used for homing instead. In firmware 1.20 and later, use the S parameter in the <a href="/User_manual/Reference/Gcodes/M574" class="is-internal-link is-valid-page" target="_blank">M574</a> command instead to indicate whether you are using a homing switch or a Z probe for homing X and Y.

Related commands: <a href="/User_manual/Reference/Gcodes/G29" class="is-internal-link is-valid-page" target="_blank">G29</a>, <a href="/User_manual/Reference/Gcodes/G30" class="is-internal-link is-valid-page" target="_blank">G30</a>, <a href="/User_manual/Reference/Gcodes/G31" class="is-internal-link is-valid-page" target="_blank">G31</a>, <a href="/User_manual/Reference/Gcodes/G32" class="is-internal-link is-valid-page" target="_blank">G32</a>, <a href="/User_manual/Reference/Gcodes/M401" class="is-internal-link is-valid-page" target="_blank">M401</a>, <a href="/User_manual/Reference/Gcodes/M402" class="is-internal-link is-valid-page" target="_blank">M402</a>.

See also: <a href="/User_manual/Connecting_hardware/Z_probe_choosing" class="is-internal-link is-valid-page" target="_blank">Choosing a Z probe</a>, <a href="/User_manual/Connecting_hardware/Z_probe_connecting" class="is-internal-link is-valid-page" target="_blank">Connecting a Z probe</a>

## M558.1: Calibrate, set or report height vs reading of scanning Z probe

Supported from RRF 3.5.0

### Parameters

- **Knn** (optional) probe number, default 0. The probe must be of a scanning type (see M558).
- **Sn.n** Height to scan above and below the trigger height, in mm. The minimum is 0.1mm and the maximum is the trigger height set by G31.
- **Ann.n** (optional) Linear coefficient of the output, in mm per count
- **Bnn.n** (optional, ignored unless A parameter is also present, default 0.0) Quadratic coefficient of the output, in mm^2 per count
- **Cnn.n** (optional, ignored unless A parameter is also present, default 0.0) Cubic coefficient of the output, in mm^3 per count

### Usage

M558.1 Knn Sn.n\
M558.1 Knn Ann.n Bnn.n Cnn.n\
M558.1 Knn

### Description

M558.1 is used to define the coefficients that calculate the height from the scanning Z probe reading. This can be done either by setting these coefficients directly, or by instigating a calibration move. Both are done with M558.1. If at least the A parameter is present, then the equation to calculate the actual height of the Z probe is set to this:

\

``` cblock
height = trigger_height + A * (probe_reading - probe_threshold) + B * (probe_reading - probe_threshold)^2 + C * (probe_reading - probe_threshold)^3
```

where trigger_height is the G31 Z parameter, and probe_threshold (or trigger value) is the G31 P parameter.\
Note that the probe_threshold (G31 P parameter trigger value) is set for the trigger_height (G31 Z parameter) during M558.1 calibration.

### Order dependency

Before M558.1 is used:

- the probe must be defined as a scanning Z probe using M558
- the probe trigger height must be set using G31
- the axes must have been homed
- the sensor must be over the bed surface and not too close to the edges of the bed
- the sensor drive current should have been set using M558.2 if necessary.

### Examples

\

``` cblock
M558.1 K1 S1.7 ; Use probe 1 to calibrate probe, scanning 1.7mm above and below trigger height set by G31 Z parameter
M558.1 K1 A-2.865e-4 B2.598e-10 C2.937e-17 ; Set coefficients for probe 1
M558.1 K1 ; report coefficients in use on probe 1
```

In the first example, if `G31 Z2` was set, the probe would calibrate in the range Z3.7 to Z0.3.

### Notes

- If the A parameter is not present but the S parameter is present then the probe is raised or lowered to (trigger_height + S_parameter) at the current XY position, then readings are taken as the probe is gradually lowered to (trigger_height - S_parameter). The readings are used to compute, store and report new values of A, B, C and the trigger threshold.
- If neither the A nor the S parameter is present, the current A, B and C values are reported, e.g.\
  \

``` cblock
M558.1 K1
Scanning probe offset: 0.184mm, A: -2.865e-4, B: 2.598e-10, C: 2.937e-17
```

- The first coefficient is the offset. It is the height difference in mm from the trigger height when the reading equals the trigger value. It is generated automatically by the calibration, and set to zero when the A parameter is used.
- The second, third and fourth coefficients are the A, B and C parameters.

See also: <a href="/User_manual/Tuning/scanning_z_probe_calibration" class="is-internal-link is-valid-page">Scanning Z Probe calibration</a>

## M558.2: Calibrate, set or report drive current and reading offset for scanning Z probe

Supported from RRF 3.5.0

### Parameters

- **Knn** (optional) probe number, default 0. The probe must be of a scanning type (see M558).
- **Snn** Drive current to set, or -1 to determine drive current and reading offset automatically. For LDC1612-based probes, when setting the current this should be in the range 0 to 31.
- **Rnnnn** (optional, default zero) Offset to subtract from the raw sensor reading. Only used if the S parameter is present and \>= 0.

### Usage

M558.2 Knn S-1\
M558.2 Knn Snn Rnnnn\
M558.2 Knn

### Description

This command is used to set the drive current of scanning Z probes that use the LDC1612 chip. If the drive current is set too low, the sensor will not work when it is close to the bed. If the drive current is set too high, it will not work when the sensor is distant from the bed. Use M122 B# (where \# is the CAN address of the board that carries the sensor) to determine whether the sensor is working normally.

### Order dependency

Before M558.2 is used, the probe must be defined as a scanning Z probe using M558.\
After M558.2 is used to change the drive current and/or reading offset, M558.1 should be used to recalibrate the probe.

### Examples

\

``` cblock
M558.2 K1 S-1 ; calibrate coil drive current and reading offset on probe 1, at current Z height
M558.2 K1 Snn Rnnnn ; set coil drive current and reading offset on probe 1
M558.2 K1 ; report coefficients in use on probe 1
```

### Notes

- When using this command with S-1 to determine the optimum drive current automatically, the sensor should first be placed at the lower distance limit (closest distance from the metal bed surface) of the intended operating range.
- The R parameter (reading offset) will be subtracted from the raw reading from the sensor in order to make the displayed Z probe reading more readable. You can use a value of zero (the default), but then you will see large readings with only the last few digits changing.
- If M558.2 is used with no S parameter then the current drive level and offset are reported, e.g.\
  \

``` cblock
M558.2 K1
Sensor drive current is 15, offset is 139919
```

See also: <a href="/User_manual/Tuning/scanning_z_probe_calibration" class="is-internal-link is-valid-page">Scanning Z Probe calibration</a>

## M558.3: Set touch mode parameters for analog probe

Supported from RRF 3.6.0

### Parameters (provisional)

- **Knn** probe number
- **Sn** Mode to use: 0 = standard mode, 1 = touch mode
- **Fnnn** Feedrate to use (mm/min) in touch mode
- **Hn.nn** Nozzle height (mm) to be assumed when touch is detected, normally negative
- **Vn.nn** Touch mode threshold, between 0.0 (very sensitive) and 10.0 (very insensitive).

### Notes

- All parameters are optional. If the K parameter is not provided then probe 0 is assumed. If other parameters are not provided then their values remain unchanged. If no parameters (except possibly K) are provided then the existing values are reported.
- In standard mode the output of an analog Z probe is compared with the threshold as the probing move progresses. When the probe output reaches the threshold, probing stops and the Z height is assumed to be equal to the trigger height. In RepRapFirmware both the threshold and trigger height are set using the G31 command.
- In touch mode the output of the probe is monitored as the probing move progresses. When the rate of change reduces sharply (the exact details depending on the sensitivity parameters) it is assumed that the nozzle has contacted the bed. The Z height is assumed to be the value set using the H parameter.
- When an analog Z probe is created using M558, the mode is set to standard mode, the feed rate in touch mode (M558.3 F parameter) is set to 200mm/min and the touch mode nozzle height and sensitivity assume default values (-0.1mm and 0.5). Fast-then-slow probing is not available in touch mode. However, you can still use the M558 A parameter to probe multiple times.
- More information is available at <a href="/User_manual/Tuning/scanning_z_probe_calibration#using-the-szp-in-touch-mode-to-set-z-height" class="is-internal-link is-valid-page">Using the SZP in touch mode to set Z height</a>.

## M558.4: Tare load cell probe

Supported from RRF 3.7.0

### Parameters

- **Knn** Z probe number (default 0)

### Example

\

``` cblock
M558.4 K0 ; tare load cell probe 0
```

### Notes

- This command latches the current load cell reading as the new baseline, so the reported force is zeroed and the check for an already triggered probe at the start of a probing move uses the new baseline.
- The probe must have been created as a load cell probe (type 12) using M558.
- Taring also happens automatically when the probe is created and at the start of every probing move, and between probing moves the baseline tracks slow drift by itself. A step change such as locking or unlocking a tool takes a few seconds to be absorbed by that tracking; use this command to zero the reading immediately instead, for example at the end of a tool change or calibration macro.

## M559: Upload file

Uploads a file of any kind over USB or a serial port. Unlike M28, the file content is not interpreted, so it may be binary.

### Parameters

- **P"filename"** File name to upload to. A name without a path is stored in the /sys folder.
- **Snnn** File size in bytes (optional). If it is not present or zero, the transfer is terminated by a special string, described below.
- **Cnnn** CRC-32 of the file (optional), either as a decimal number or as a hex number in curly brackets, e.g. `C{0x9abcdef0}`. This is the same checksum that M38 reports. If it is not present or zero, the file is not checked.

### Examples

\

``` cblock
M559 P"config.g" S1482 C2596069104
M559 P"0:/macros/home-all" S310 C{0x4be30f52}
M559 P"config.g"
```

### Notes

After sending M559, wait for the reply `Writing to file: filename` and then send the file content. If the reply is an error, the file could not be opened and nothing must be sent. With the S parameter exactly that many bytes are taken as file content. Without it the file content must be followed by the string `<!-- **EoF** -->`, which therefore cannot occur in the file itself.

When the file is complete, the reply is `Done saving file.` in Marlin emulation and empty otherwise. If the CRC-32 does not match, the reply is the error `CRC32 checksum doesn't match` and the file is left on the SD card as received.

A hex number without curly brackets (`C0x9abcdef0`) is not supported. RepRapFirmware reads it as zero, so the file is not checked.

RRF 3.6.5 and 3.7.1 and later: if the host closes the USB port during an upload, the upload is aborted and the partial file is deleted. In earlier versions the commands of the next connection were written to the file. Duet 2 WiFi/Ethernet and Duet 2 Maestro do not detect the closed port, so there an upload must still be completed or the board reset.

In SBC mode M559 can be sent to USB or another serial port of the main board. Sent via DSF it is supported only on code stream connections of DSF 3.7.1 and later, where it works as described here except that an existing file is kept if the CRC-32 does not match. In all other cases DSF rejects it, because the file content cannot follow the command.

In RRF 3.1 and earlier, the default filename is config.g and the default path is /sys. In RRF 3.2 and later there is no default filename.

Quotation marks around the filename are mandatory in RRF 3.2 and later.

Was used by the original web interface to upload a configuration file. Can now be used to upload any file.

## M560: Upload file

Uploads a file to the web folder. It works like <a href="/User_manual/Reference/Gcodes#m559-upload-file" class="is-internal-link is-valid-page">M559</a> in every other respect.

### Parameters

- **P"filename"** File name to upload to. A name without a path is stored in the /www folder.
- **Snnn** File size in bytes (optional). If it is not present or zero, the transfer is terminated by a special string, described below.
- **Cnnn** CRC-32 of the file (optional), as a decimal number or as a hex number in curly brackets. See M559.

### Examples

\

``` cblock
M560 P"index.html"
```

### Notes

In RRF 3.1 and earlier, the default filename is reprap.htm and the default path is /www.

After sending M560, wait for the reply `Writing to file: filename` and then send the file. Without the S parameter the file must be terminated by the string `<!-- **EoF** -->`. Clearly that string cannot exist in the body of the file, but can be put on the end to facilitate this process.

See the notes on M559 for the replies, the CRC-32 check, aborted uploads and SBC mode.

## M561: Set Identity Transform

### Examples

\

``` cblock
M561
```

### Description

This cancels any bed-plane fitting as the result of probing (or anything else) and returns the machine to moving in the user's coordinate system.

## M562: Reset temperature fault

### Parameters

- **Pnnn** Heater number

### Examples

\

``` cblock
M562 P2 ; Reset a temperature fault on heater 2
```

### Notes

If the heater has switched off and locked because it has detected a fault, this will reset the fault condition and allow you to use the heater again. Obviously to be used with caution. If the fault persists it will lock out again after you have issued this command. P0 is heater H0, P1 is heater H1, and so on.

In firmware 1.20 and later, M562 with no parameters will clear a heater fault on all heaters.

## M563: Define or remove a tool

### Parameters

- **Pnnn** Tool number (0 to 49 in RRF 3.x)
- **S"name"** Tool name (optional)
- **Dnnn** Extruder drive(s)
- **Hnnn** Heater(s)
- **Fnnn** Fan number(s) to use as print cooling fans for this tool (RepRapFirmware 1.16 and later)
- **Xnnn** Axis or axes to map X movement to (RepRapFirmware 1.16 and later)
- **Ynnn** Axis or axes to map Y movement to (RepRapFirmware 1.19 and later)
- **Znnn** Axis or axes to map Z movement to (RepRapFirmware 3.5 and later)
- **Lnnn** Drive to use for filament mapping. By default RRF will use the first and only extruder drive if this parameter is not specified (supported by RRF \>= 2.02)
- **Rnn** Spindle number (RepRapFirmware 3.3 and later)

### Examples

\

``` cblock
M563 P0 D0:2:3 H1:3 ; create a tool using extruder drives 0, 2 and 3 and heaters 1 and 3
M563 P1 D1 H2 X3 ; create a tool using extruder drive 1 and heater 2 with X movement mapped to the U axis
M563 P2 D0:1 H1:2 X0:3 F0:2 ; create a tool using extruder drives 0 and 1, heaters 1 and 2, with X movement mapped to both X and U axes and fan 0 mapped to fans 0 and 2
M563 P3 D0 H1 S"Chocolate extruder" ; create a named tool using extruder drive 0 and heater 1
M563 P1 D-1 H-1 ; Delete tool 1
```

### Description

Tools are usually (though not necessarily) extruders. Normally an M563 command to define a tool is immediately followed by a G10 command to set the tool's offsets and temperatures (temperatures can also be set with M568).

**P** The 'P' field specifies the tool number. In RRF3, tool numbers may be between 0 and 49. In RRF2 they may be between 0 and 65535. If you use the M563 command with a P value for a tool that has already been defined, and you provide any other parameters, that tool is redefined using the new values you provide.

**D** The 'D' field specifies the drive(s) used by the tool - in the first example drives 0, 2 and 3. The 'D' field number corresponds to the 'E' parameter defined in the M584 command. '0' means first 'E' driver in M584 and so on. Drive 0 is the first drive in the machine after the movement drives (usually X, Y and Z). If there is no 'D' field the tool has no drives. Tools are driven using multiple values in the 'E' field of G1 commands, each controlling the corresponding drive in the 'D' field above, as follows:\
\

``` cblock
G1 X90.6 Y13.8 E2.24:2.24:15.89
G1 X70.6 E0:0:42.4
```

The first line moves straight to the point (90.6, 13.8) extruding a total of 2.24mm of filament from both drives 0 and 2 and 15.98mm of filament from drive 3. The second line moves back 20mm in X extruding 42.4mm of filament from drive 3.

Alternatively, if the slicer does not support generating G1 commands with multiple values for the extrusion amount, the M567 command can be used to define a tool mix ratio.

**H** The 'H' field specifies the tool's heaters - in the first example heaters 1 and 3. Heater 0 is usually the hot bed (if any), so the first extruder heater is usually 1. If there is no H field the tool has no heaters. It is permissible for different tools to share some (or all) of their drives and heaters. So, for example, you can define two tools with identical hardware, but that just operate at different temperatures.

**F** The print cooling fan number(s) of the tool, default 0. Use this parameter if you are not using fan 0 as the print cooling fan for the tool you are defining. **You do not need to, and must not, list the fan numbers of thermostatic hot end fans here**. To use more than one print cooling fan for the tool, the definition would typically look like this:\
\

``` cblock
M563 P0 D0 H1 F0:1 ; tool 0 uses extruder drive 0 and heater 1. Fan 0 and Fan 1 are used by tool 0 as print cooling fans.
```

**R** The spindle number mapped to this tool. (RRF \>= 3.3)\
\

``` cblock
M563 P0 R0 ; assign spindle 0 to tool 0
```

**X, Y, Z** The X, Y and Z mapping options are used to create tools on machines with multiple independent X, Y and/or Z carriages. The additional carriages are set up as axes U, V etc. (see M584) and the X/Y/Z mapping option in M563 defines which carriage or carriages are used. Axes are mapped in the order XYZUVWABC, where X=0, Y=1, Z=2, U=3 etc., not by driver number.

**S** As shown in the example above, the S parameter can be used to give a tool a name.

RepRapFirmware maps the loaded filament on a per-extruder basis, so if you have a mixing tool (one with more than one extruder), the **L** parameter tells the web interface which filament to display. If there is more than one extruder and the L parameter is omitted, no filament is displayed at all.

### Notes

- In **RepRapFirmware 3.x**, in order to avoid the serialised object model getting very large, the P parameter (tool number) may not exceed 49.

- M563 with just a P parameter just reports the existing configuration of the tool. Therefore, if you want to create a tool with no heaters and no extruders, you must provide at least one other parameter. For example, you can use the S parameter to name the tool.

- RepRapFirmware allows the deletion of existing tools if M563 is called in this way:\
  \

  ``` cblock
  M563 P1 D-1 H-1
  ```

- RepRapFirmware 3.0 and earlier supports an additional form of the M563 command. The command:\
  \

  ``` cblock
  M563 S1
  ```

  means add 1 (the value of the S parameter) to all tool numbers found in the remainder of the current input stream (e.g. the current file if the command is read from a file on the SD card), or until a new M563 command of this form is executed. The purpose of this is to provide compatibility between systems in which tool numbers start at 1, and programs such as slic3r that assume tools are numbered from zero. This functionality has been deprecated and removed from RRF 3.1.0 and later.

## M564: Limit axes

### Parameters

- **Hnnn** H1 = forbid movement of axes that have not been homed, H0 = allow movement of axes that have not been homed (firmware 1.21 and later)
- **Snnn** S1 = limit movement within axis boundaries, S0 = allow movement outside boundaries
- **Rnnn** R1 = clamp relative moves that exceed the axis boundaries to those boundaries (default), R0 = throw an error instead (firmware 3.7 and later)

### Examples

\

``` cblock
M564 S0 H0
```

### Description

Allow moves outside the print volume and before homing, or not. If the S parameter is 0, then you can send GCodes to drive the RepRap outside its normal working volume, and it will attempt to do so. Likewise if the H parameter is zero you can move the head or bed along axes that have not been homed. The default behaviour is S1 H1. On some types of printer (e.g. Delta and SCARA), movement before homing may be prohibited regardless of the H parameter.

When S1 is in effect, a G0 or G1 command with no H parameter may command a move to a position that the machine cannot reach (as defined by the axis limits set by M208, the kinematics and the configured bed radius if applicable). In RRF 3.7 and later, an absolute move of this kind is reported as an error in all machine modes. A relative move is limited to the reachable area if R1 is in effect, or reported as an error if R0 is in effect. In RRF 3.6 and earlier, in FDM mode the move is limited to the reachable area without a warning, and in CNC and Laser mode the move is reported as an error.

## M566: Set allowable instantaneous speed change

### Parameters

- **Xnnn** Maximum instantaneous speed change of the X axis (mm/min)
- **Ynnn** Maximum instantaneous speed change of the Y axis
- **Znnn** Maximum instantaneous speed change of the Z axis
- **Ennn** Maximum instantaneous speed change of the extruder drives
- **Pn** Jerk policy (RepRapFirmware 2.03 and later)

### Examples

\

``` cblock
M566 X600 Y600 Z50 E600
```

### Description

Sets the maximum allowable speed change (sometimes called 'jerk speed') of each motor when changing direction.

The model files and GCode files used by 3D printers and CNC machines generally render circles and other curved shapes as a sequence of straight line segments. If the motors were not allowed any instantaneous speed change, they would have to come to a stop at the junction between each pair of line segments. By allowing a certain amount of instantaneous speed change, printing speed can be maintained when the angle between the two line segments is small enough.

**X** and **Y** parameter: If you set the X and Y values too low, then the printer will be slow at printing curves. If they are too high then the printer may be noisy when cornering and you may suffer ringing and other print artefacts, or even missed steps.

**Z** parameter: When mesh bed compensation is used, movement may be jerky if the allowed Z jerk is too low, because the Z speed needs to change abruptly as the head moves between squares in the mesh.

**E** parameter: Generally, extruder jerk can be set high, between 3000 and 6000 mm/min. If set too low, it will limit the acceleration of other axes.

**P** parameter: The default jerk policy is 0, which replicates the behaviour of earlier versions of RRF (jerk is only applied between two printing moves, or between two travel moves, and only if they both involve XY movement or neither does). Changing the jerk policy to 1 allows jerk to be applied between any pair of moves.

### Notes

- In RRF 3.6.0 and later, jerk limits set using M566 (or the default jerk limits if M566 has never been used) can no longer be exceeded by a subsequent M205 command. In config.g you should use M566 to set the maximum jerk values that the machine can use reliably. You may also set default values using M205 if you want these to be lower. In previous firmware versions, M566 and M205 both adjusted a single set of jerk limits. In this release, RRF maintains separate machine jerk limits and jerk limits for the current job. M566 sets both jerk limits, whereas M205 sets only the jerk limits for the current job. The current job jerk limits are constrained to be no higher than the machine jerk limits. This allows slicers to use M205 to change the allowed jerk without exceeding machine limits.
- The minimum jerk speed supported is 0.1mm/sec (RRF 2.02 and later).
- RepRapFirmware does not support individual motor settings where an axis has multiple motors connected to different stepper drivers. The first parameter specified will be used for all motors on the axis. You should use identical motors on any axis that has more than one motor to avoid unexpected behaviour.
- Example: If you have two motors on your Z axis, physically connected to Z and E0 stepper drivers, configured with M584 Z2:3, set M566 Z50, not M566 Z50:50

## M567: Set tool mix ratios

### Parameters

- **Pnnn** Tool number. If this parameter is not provided, the current tool is used.
- **Ennn** Mix ratios

### Examples

\

``` cblock
M567 P2 E0.1:0.2:0.1:0.6
```

This example sets the mix ratio for tool 2 (the P value). When a G1 or G0 command contains only a single E value but the current tool uses multiple extruders, each extruder will extrude the amount specified in the E parameter times the mix value for that tool. For example:\
\

``` cblock
G1 X20 E1.3
```

This will move to X=20 extruding a total length of filament of 1.3mm. The first drive of tool 2 will extrude 0.1\*1.3mm, the second 0.2\*1.3mm and so on. The ratios don't have to add up to 1.0 - the calculation done is as just described. But when using a mixing hot end it is normally sensible if they do, otherwise under- or over-extrusion would occur. When printing concurrently with multiple print heads (e.g. ditto printing on an IDEX machine), it is normal for each print head to have a \[total\] extrusion factor of 1.0.

### Notes

**WARNING**: Currently the firmware will allow the setting of a mixing ratio where every extruder will drive at 100% - in case of a setup where several extruders feed the same hot end (like Diamond Hotends) this can lead to dangerously high pressures that could damage the printer.

The default is for the first driver to be set to 1, and all others to be set to 0. (i.e. for 2 drivers the default is E1:0)

The number of E values must be the same as the number of drives of the tool. If it is not, the mix ratios are not changed.

## M568: Set Tool Settings

*Available in RepRapFirmware 3.3 and later. The R and S parameters are alternatives to the temperature-setting functions of G10, which may be deprecated in the future.*

### Usage

- M568 Pnnn Rnnn Snnn Fnnn An

### Parameters

- **Pnnn** Tool number. If this parameter is not provided, the current tool is used.
- **Rnnn** Standby temperature(s)
- **Snnn** Active temperature(s)
- **Fnnn** Spindle RPM
- **An** Required heater state: 0 = off, 1 = standby temperature(s), 2 = active temperature(s). Supported in RRF 3.3 and later. If there is a current tool and the P parameter specifies a different tool, then any heaters used by the current tool are not affected.

### Examples

\

``` cblock
M568 P1 R140 S205 ; set standby and active temperatures for tool 1
M568 P0 F5200 ; set spindle RPM for tool 0
M568 P2 A1  ; set tool 2 heaters to their standby temperatures
```

### Description

The **R** value is the standby temperature in °C that will be used for the tool, and the **S** value is its operating temperature. If you don't want the tool to be at a different temperature when not in use, set both values the same.

The **F** value will be used to set the configured spindle RPM for this tool's spindle. This value is direction-independent and needs to be given as a positive number. If the spindle is already running it will apply the new speed to the current direction (selected by M3/M4) immediately.

### Notes

Remember that any parameter that you don't specify will automatically be set to the last value for that parameter.

RepRapFirmware will report the tool parameters if only the tool number is specified.

Temperatures set with M568 do not wait for the heaters to reach temp before proceeding. In order to wait for the temp use an M116 command after the M568 to wait for temps to be reached.

See the <a href="/User_manual/Reference/Gcodes/T" class="is-internal-link is-valid-page" target="_blank">T code (select tool)</a> below. In tools with multiple heaters the temperatures for them all are specified thus: R100.0:90.0:20.0 S185.0:200.0:150.0 .

See also <a href="/User_manual/Reference/Gcodes/M585" class="is-internal-link is-valid-page" target="_blank">M585</a>.

## M568: Turn off/on tool mix ratios (deprecated)

***Deprecated:** from firmware 1.19 onwards, this command is no longer required or supported.*

### Parameters

- **Pnnn** Tool number
- **Snnn** Whether mix ratios should be activated. 0 (default) mixing is turned off; non-zero it is turned on.

### Examples

\

``` cblock
M568 P2 S0
```

Turn on/off automatic mix ratios for tool 2.

### Notes

If a G1 command for the tool provides just one E value, then the mix ratio defined by M567 will always be used.

After turning off, G1 commands must send as many E values as the tool has drives: G1 X20 E0.2:0.4:0.166:0.3

## M569: Set motor driver direction, enable polarity, mode and step pulse timing

### Parameters

- **Pnnn** Motor driver number
- **Snnn** Direction of movement of the motor(s) attached to this driver: 0 = backwards, 1 = forwards (default 1)
- **Rnnn** Driver enable polarity: 0 = active low, 1 = active high, -1 = driver is always disabled and is not monitored, and in the case of external drivers the error input is ignored (default 0)
- **Tnnn** (firmware 1.14 and later) Minimum driver step pulse width and interval in microseconds
- **Taa:bb:cc:dd** (firmware 1.21 and later) Minimum driver step pulse width, step pulse interval, direction setup time and direction hold time, in microseconds (only applies to external drivers connected to Duet 2, Duet 3 Mini 5+, Duet 3 MB6XD and Duet 3 Expansion 1XD)
- **Dnn** (firmware 2.0 and later, only applies to TMC2660, TMC22xx, TMC2160 and TMC5160 stepper drivers) Driver mode: 0=constant off time, 1=random off time (TMC2660 drivers only), 2=spreadCycle, 3=stealthChop (mode 3 for TMC22xx/TMC2160/TMC5160 only), 4=Closed Loop, 5=Assisted open loop (modes 4 and 5 are only for Duet 3 closed loop controllers and motors such as the <a href="/Duet3D_hardware/Duet_3_family/Duet_3_Expansion_1HCL" class="is-internal-link is-valid-page" target="_blank">1HCL</a> and the <a href="/Duet3D_hardware/Duet_3_family/Duet_3_Motor_23CL" class="is-internal-link is-valid-page" target="_blank">Motor23CL</a>). The default is spreadCycle for all drivers from RRF 3.4, and stealthChop2 for TMC22xx in RRF 3.3 and earlier. In stealthChop mode the drivers will switch over to spreadCycle automatically at high speeds, see the V parameter.
- **Fnn** (firmware 2.02 and later) Off-time in the chopper control register, 1 to 15
- **Cnnnn** (firmware 2.0 and later, only applies to TMC2660, TMC22xx, TMC2160 and TMC5160 stepper drivers) Lowest 17 bits of the chopper control register value. On TMC22xx, TMC2160 and TMC5160 drivers only the TOFF, HSTRT, HEND and TBL fields are used. In RRF 3.7.0 and later the TPFD, FD3 and DISFDCC fields can also be set on TMC2160, TMC5160 and TMC2240 drivers, and M569 reports only the bits of the chopper control register that the C parameter can set. See the CHOPCONF register in the driver datasheet for the bit positions of these fields.
- **Bnn** (firmware 2.02 and later) Blanking time (*tbl*) in the chopper control register, 0 to 3. See the TMC driver datasheet.
- **Hnn** (firmware 2.02 and later) *thigh* parameter for those stepper driver chips that support it, e.g. TMC5160 and TMC2160. Send M569 P# (where \# is the driver number) with no additional parameters to see how this translates into mm/sec. See also the V parameter.
- **Yaa:bb** or **Yaa:bb:cc** (firmware 2.02 and later) Hysteresis start, end and decrement values in the chopper control register. The values are raw register fields (5/0 means HSTRT +6, HEND −3). See the TMC driver datasheet for the meaning.
- **Vnnn** (firmware 2.02 and later) *tpwmthrs* parameter for those stepper driver chips that support it. This is the interval in clock cycles between 1/256 microsteps below which the drivers will switch from stealthChop to spreadCycle mode. Only applies when the driver is configured in stealthChop mode. Typical values are from 100 (high speed) to 4000 (low speed). Send M569 P# (where \# is the driver number) with no additional parameters to see how this translates into mm/sec.
- **Unn** (firmware 3.6.0 onwards) for stepper drivers that support *globalscaler* (TMC5160/2160). This is the maximum value to use for iRun current scaler, 0-31. U-1 restores the default. A value below 16 gives a warning, because it may result in poor microstep performance. If not set (and in older firmware versions), this is set to 31 and globalscaler is calculated, otherwise iRun will be set to the value specified. However if the target current can't be reached by reducing globalscaler alone, iRun and iHold are also reduced. Likewise, if the target current is high then iRun and iHold may be increased to achieve it. This means iRun and iHold may be set differently from the values specified to ensure the requested current is applied to the motors. Sending `M569 Px` can be used to verify the iRun value used and the calculated current the driver will actually apply to the motor. Setting iRun directly can allow setting hysteresis start/end values that are more suitable for specific motors, resulting in lower noise. In theory this should only be needed when using low-inductance motors, or a high motor supply voltage (e.g. 48V). You can use the Excel calculator provided by TMC to help tune iRun and hysteresis values.

### Examples

\

``` cblock
M569 P0 S0        ; reverse the direction of the motor attached to driver 0
M569 P5 R1 T2.5:2.5:5:0  ; driver 5 requires an active high enable, 2.5us minimum step pulse, 2.5us minimum step interval, 5us DIR setup time and no hold time
```

### Notes

- If no T parameter is given, then on boards having internal drivers the step pulse width and interval are guaranteed to be suitable for the on-board drivers only, and will generally be too fast for external drivers. On the EXP1XD board the default is T2.7:2.7:2.7:2.7. On the MB6XD board the default is T2.5:2.5:2.5:2.5.
- The T values get rounded up to the next highest value supported by the firmware. So the values reported back may be a little higher than you requested.
- **RepRapFirmware takes the highest T parameters seen in any M569 command, and applies those values to all drivers for which any nonzero T parameter was specified.** So if you want to reduce the T parameters, you will need to do that on all drivers that already have nonzero T parameters. On the MB6XD this means that if you want to reduce the T values below the defaults, you need to do this on all six drivers even if you are not using all of them. Additionally, on all main boards except for the MB6XD, if you reduce the T parameters then you must restart the firmware for the change to take effect. On Duet 3 systems with CAN-connected expansion boards this note applies separately to each board. It does not apply to the EXP1XD because that board has only one driver.
- Some versions of RepRapFirmware prior to 1.14 also provided XYZ and E parameters to allow the mapping from axes and extruders to stepper driver numbers to be changed. From 1.14 onward, this functionality is provided by M584 instead.
- In RRF 3.7.0 and later the direction (S parameter) and, for smart drivers, the driver mode (D parameter) of each driver are reported in object model field `boards[].drivers[].config`.

## M569.1: Stepper driver closed loop configuration

### Parameters

- **Pnn** Motor driver number
- **Tn** Encoder type: 0=none (default), 1=linear quadrature encoder plus Duet3D magnetic shaft encoder (RRF 3.5 and later only), 2=quadrature motor shaft encoder, 3=<a href="/Duet3D_hardware/Accessories/Magnetic_Encoder" class="is-internal-link is-valid-page">Duet3D magnetic encoder</a> (RRF 3.5 and later only)
- **Cn.n** In RRF 3.4, for a quadrature motor shaft encoder (T2) this is the number of counts per full step. In RRF 3.5 and later, for a quadrature shaft encoder (T2) or linear composite encoder (T1) it is the number of quadrature encoder pulses per revolution. Not required for a magnetic shaft encoder.
- **En.n:m.m** Error thresholds. If m.m is nonzero then whenever the actual position is more than m.m full motor steps of the desired position, this will be reported as a driver error. If n.n is nonzero and n.n \< m.m then whenever the actual position is more than n.n full steps of the desired position but is less than m.m full steps, this will be reported as a driver warning. (Default: n.n=2.0, m.m=4.0) The action that is taken on an error/warning can be configured using the <a href="/User_manual/RepRapFirmware/Events" class="is-internal-link is-valid-page">event system</a>
- **Sn.n** (optional, RRF 3.5 and later only) Motor full steps per revolution, default 200.
- **Rn.n** Proportional constant
- **In.n** (optional) Integral constant
- **Dn.n** (optional) Derivative constant
- **Vn.n** (optional, RRF 3.5 and later only) Velocity feedforward constant
- **An.n** (optional, RRF 3.5 and later only) Acceleration feedforward constant
- **Bn.n** (optional, RRF 3.7 and later only) Position error deadband in full steps. While no movement is commanded, position errors up to this value are ignored by the closed loop controller so that it does not react to encoder noise at standstill. Larger errors are reduced by the deadband before the closed loop controller uses them. By default the deadband is set automatically to the spacing of one encoder count; a positive value overrides this, B0 disables the deadband, and a negative value restores the automatic setting. M569.1 with only the P parameter reports the deadband in use.
- **Hn.n** (optional, RRF 3.5 and earlier only) Minimum holding current as a percentage of the configured motor current when operating in closed loop mode
- **Qn.n** (optional, RRF 3.5 and later only) Motor torque in newton-metres per amp of peak motor current
- **Y"type"** (optional, RRF 3.6.2 and later only) Type of magnetic encoder used, only matters when using T1 or T3. Defaults to "as5047d" if not provided.

### Description

Sets the configuration parameters of a closed loop driver. See the <a href="/User_manual/Reference/Gcodes/M569" class="is-internal-link is-valid-page" target="_blank">M569</a> D parameter for switching a driver to closed loop after it has been configured.

For RRF 3.4, if you are using a quadrature encoder on the motor shaft, the encoder counts per full step (Cn.n) can be found from the datasheet of the encoder being used. If the value is stated as counts per revolution (CPR), divide by the steps per revolution of the stepper motor to get the count per step. For example, a 1000 CPR encoder attached to a 200 step/rev (1.8 deg/step) motor will have a count per step of 1000 ÷ 200 = 5.

### Notes

- Supported for drivers attached to:
  - <a href="/Duet3D_hardware/Duet_3_family/Duet_3_Expansion_1HCL" class="is-internal-link is-valid-page" target="_blank">Duet 3 Expansion 1HCL boards</a>
  - <a href="/Duet3D_hardware/Duet_3_family/Duet_3_Motor_23CL" class="is-internal-link is-valid-page" target="_blank">Duet 3 Motor 23CL</a>
  - <a href="/Duet3D_hardware/Duet_3_family/INDX_Toolboard" class="is-internal-link is-valid-page" target="_blank">INDX Toolboard</a>
- The E parameter defaults to 0.0:0.0 in RRF 3.4.x. **If you do not override this default, then failure to maintain position will not be reported.**
- In RRF 3.7.0 and later, n.n is also the trigger point of an encoder endstop, see the S5 endstop type of M574. While such a homing move is running the position error is expected, so it is not reported as a driver warning or error.
- See <a href="/User_manual/Tuning/Duet_3_1HCL_tuning" class="is-internal-link is-valid-page" target="_blank">Tuning the Duet 3 Expansion 1HCL</a> for further details on setting the proportional/integral/derivative constants.
- The Q parameter is relevant, and required, only when the driver is put into torque mode, see M569.4.

## M569.2: Read or write stepper driver register

*Duet 3 Expansion 1HCL reading of stepper driver registers fixed in RRF 3.5.1.\
Supported in RRF 3.4.0 and later on main boards and CAN-connected boards with TMC22xx or TMC51xx stepper drivers.\
Supported in RRF 3.3 and later on main boards only, with TMC22xx or TMC51xx stepper drivers.\
Sine table waveform correction (S, J and O parameters) supported in RRF 3.7.0 and later, on Duet 3 MB6HC main board drivers and on CAN-connected drivers with TMC5160/2160 or SPI-connected TMC2240 stepper drivers (e.g. EXP3HC, EXP1HCL, M23CL).*

### Parameters

- **Pnn** Motor driver number
- **Rnn** Register number, 0-127
- **Vnnnn** Value to write (optional)
- **Snn** Harmonic of the electrical cycle to correct, must be a multiple of 4 (4, 8, 12 or 16)
- **Jnnn** Correction magnitude in degrees, 0 to 90. J0 removes the correction for that harmonic
- **Onnn** Correction phase in degrees, 0 or 180 (default 0)

### Examples

\

``` cblock
M569.2 P1 R0
M569.2 P0.0 S4 J1.28 O180
M569.2 P40.0 S4 J1.28
M569.2 P0.0
```

### Description

If the V parameter is not provided, this command reads the specified register and returns the value of that register. If the V parameter is provided, that value is written to the specified register.

**WARNING!** Use of M569.2 to write stepper driver registers may result in damage to the stepper drivers, for example from excessive motor current or insufficient blanking time.

If the S parameter is provided, the command instead modifies the driver's programmable microstep table, applying a sinusoidal correction of the given harmonic to the current waveform to compensate for motor and driver non-linearity. Up to 4 harmonics can be corrected per driver. Because a single table is shared by both coils, only harmonics that are multiples of 4 can be represented, and the phase is restricted to 0 or 180 degrees; corrections that cannot be represented are rejected. The command waits for motion to stop before writing the table.

M569.2 with only the P parameter reports the corrections in force, for example "Driver 0.0 waveform correction: S4 J1.276 O180.0", or "none" if the driver has none.

Corrections are not saved over a reset, so they belong in config.g.

## M569.3: Read Motor Driver Encoder via secondary CAN bus

*Supported on Duet 3 MB6HC and MB6XD boards with ODrives connected to the second CAN bus and Hangprinter kinematics configured*

Report the current motor encoder positions to the host in units of arc degrees (1/360ths of a turn), relative to some reference position that you set with the **S** parameter.

### Parameters

- **Pnn** Motor driver number, or board address and driver number. Several (remote) drivers may be specified, separated by colons. No more than the number of visible axes, as specified by M584 P parameter, are allowed.
- **S** Sets an encoder reference point. Current and subsequent M569.3 Pn.n calls return numbers that are relative to the M569.3 Pn.n S call.

### Examples

\

``` cblock
M569.3
Error: M569: missing parameter 'P'
```

\

``` cblock
M569.3 P54.0
Error: M569.3: Message not received
```

\

``` cblock
M569.3 P50.0:51.0:52.0:53.0
[-155.28, -4089.60, 6842.04, 0.00, ],
```

\

``` cblock
M569.3 P53.0:51.0:52.0:50.0
[0.00, -4089.60, 6842.04, -155.28, ],
```

\

``` cblock
M569.3 P53.0:51.0:52.0:50.0 S
[0.00, 0.00, 0.00, 0.00, ],
```

\

``` cblock
M569.3 P49.0
Error: M569.3: Max CAN addresses we can reference is 4. Can't reference board 49.
```

### Notes

Before the first call with the **S** parameter, the reference is unknown and arbitrary.

If **P** is not supplied, an error is returned.

A maximum of four CAN-connected drivers can be reached with M569.3 counting from machine boot. CAN addresses that fail to respond don't count towards this maximum.

## M569.4: Set Motor Driver Torque Mode

*Supported in firmware 3.5 on Expansion 1HCL and M23CL devices when in closed loop mode. Also supported in firmware 3.4 and later on Duet 3 MB6HC and MB6XD boards with ODrives connected to the second CAN bus and Hangprinter kinematics configured.*

Tell one or more motor drivers to apply a specified torque regardless of position.

### Parameters

- **Pn.n** Motor CAN address and driver number. Can also be a colon-separated list of driver numbers.
- **Tn.n** The torque to apply in units of Nm, or zero to leave torque mode. Applying the requested torque is dependent on the M569.1 Q parameter having been specified correctly (not applicable to Hangprinter/ODrive). The sign of T sets the direction relative to the M569 direction setting
- **Vn.n** (optional) Maximum speed to move at in full steps per second. A zero (the default) or negative value means no limit. Not supported on Hangprinter/ODrive.

### Examples

\

``` cblock
M569.4
Error: M569: missing parameter 'P'
```

\

``` cblock
M569.4 P50.0:51.0
Error: M569: missing parameter 'T'
```

\

``` cblock
M569.4 P50.0 T0.001
0.001000 Nm
```

\

``` cblock
M569.4 P50.0:51.0 T0
pos_mode, pos_mode
```

### Notes

- If the **P** or **T** parameter is missing, then no action is taken.
- Use the Q parameter of the M569.1 command to specify the torque constant of the motor.
- The driver is put back into position mode by requesting zero torque (T0)
- Sending a regular motion command (e.g. G1) that requests movement by the motor also puts the motor back into position mode.
- Machine position is not updated in torque mode in RRF 3.7.0 or earlier. This will be changed in a future version.
- Hangprinter's "torque mode" is implemented as a RepRapFirmware macro that depends on M569.4.

## M569.5: Closed loop data collection

Collect performance data from a drive whilst in closed loop mode. Can be used alongside the Duet <a href="https://github.com/Duet3D/Closed-Loop-Plugin" class="is-external-link" target="_blank" rel="noreferrer">Closed Loop plugin</a> for visualisation. Records back to a CSV file located in the /sys/closed-loop directory, which will be created if it does not exist.

### Parameters

- **Pnn** Motor driver number
- **F"filename.csv"** Filename to write to, optional, defaults to *driveraddr_datetime.csv*. All files are stored in the *sys/closed-loop* directory.
- **An** Mode: 0=record immediately, 1=record when the target position of the motor is next changed (i.e. on next move)
- **Rnn** Sample rate. Measured in samples per second. If R0 is sent, the board will record as fast as possible.
- **Dnn** Variables filter. Determines which variables are recorded. See below for a list of available variables and how they are represented.
- **Vnn** Perform a tuning manoeuvre. Available manoeuvres are described below.
- **Snn** Number of samples to record. When recording with rate R0, this sample rate is limited depending on the number of variables being recorded. The command will report back the maximum allowable samples if the maximum is exceeded. The maximum allowable samples may differ between board types since it is dependent on the available RAM.

### Description

The following variables are available to record:

| Variable Name | Description | Variable ID |
|:---|:---|----|
| Raw Encoder Reading | The raw reading that the expansion board has read from the encoder. For a quadrature encoder, this represents the number of pulses received, so may be 4 times the expected CPR. | 1 |
| Measured Motor Steps | The current position of the motor measured in the standard unit of 'steps'. Similar to raw encoder reading, but will be standardised across different types of encoders with different CPRs. | 2 |
| Target Motor Steps | The number of steps that the motor has been commanded to take. This becomes the target signal fed into the PID controller. | 4 |
| Current Error | The difference between the current motor steps and the target motor steps. Directly used as an input to the PID controller. | 8 |
| PID Control Signal | The control signal (normalised between -255 and 255) coming from the PID controller. | 16 |
| PID P Term | The value of the PID controller's P term. | 32 |
| PID I Term | The value of the PID controller's I term. | 64 |
| PID D Term | The value of the PID controller's D term. | 128 |
| Measured Step Phase | The current position of the motor's stator, expressed as the proportion of the way through the motor's 4-step cycle. Normalised between 0-4095. | 256 |
| Desired Step Phase | The angle for which current will be applied. For maximal torque, this value will be 25% ahead of step phase; for minimal torque, this value will equal step phase. | 512 |
| Phase Shift | The difference between the desired step phase and the step phase. Roughly proportional to torque applied. | 1024 |
| Coil A Current | The current running through coil A, expressed as a proportion of the motor's maximum current normalised between -255 and 255. | 2048 |
| Coil B Current | The current running through coil B, expressed as a proportion of the motor's maximum current normalised between -255 and 255. | 4096 |
| PID V Term | The value of the PID controller's V term. | 8192 |
| PID A Term | The value of the PID controller's A term. | 16384 |
| Motor current fraction | The fraction of the configured motor current that is set. | 32768 |

To record multiple variables, sum the variable IDs and pass the resulting value as the D parameter. For example, to record coil A current (2048) and coil B current (4096), use D6144.

The following manoeuvres are available:

| Manoeuvre Name | Description | Manoeuvre ID |
|:---|:---|----|
| Polarity Detection and Zeroing | Detects in which orientation the stepper motor coils are connected. This will also detect if a motor's wiring is faulty or it is not plugged in. Ensures that a feedback reading of 0 corresponds to the position the encoder assumes when only coil A is energised. Note this move would normally be carried out using M569.6 prior to PID loop tuning. | 1 |
| Absolute SPI Encoder Calibration | Calibrates the encoder positions to the motor. Note this move would normally be carried out using M569.6 prior to PID loop tuning and only needs to be done once per motor, encoder and 1HCL combination. | 2 |
| Step Manoeuvre | Applies a sudden change of 4 full steps to the PID target to view the step response of the PID controller. | 64 |

### Examples

The usual way of generating a move and collecting the data is to send something like:\
\

``` cblock
M569.5 P50.0 S2000 A1 R0 D24831 V0 G91 G1 H1 X5 F6000 G90
```

Using driver 0 attached to board 50 (P50.0), record 2000 samples (S2000) during the following move (A1) as fast as possible (R0) of variable IDs 1, 2, 4, 8, 16, 32, 64, 128, 8192 and 16384 (D24831), not using a tuning manoeuvre (V0). A switch to relative positioning (G91) is followed by a homing move (G1 H1), moving +5mm in the X axis at 6000mm/min (F6000, or 100mm/second), and then switched back to absolute positioning (G90).

\

``` cblock
M569.5 P50.0 S500 A0 R0 D6 V64
```

Record 500 samples (S500) of the current motor steps and target motor steps (D6) of driver 0 attached to board 50 (P50.0) immediately (A0) and as fast as possible (R0) whilst performing a step manoeuvre (V64).

### Notes

**The Duet <a href="https://github.com/Duet3D/Closed-Loop-Plugin" class="is-external-link" target="_blank" rel="noreferrer">Closed Loop plugin</a> can be used to generate and run M569.5 commands.**

Supported for drivers attached to:

- <a href="/Duet3D_hardware/Duet_3_family/Duet_3_Expansion_1HCL" class="is-internal-link is-valid-page" target="_blank">Duet 3 Expansion 1HCL boards</a>
- <a href="/Duet3D_hardware/Duet_3_family/Duet_3_Motor_23CL" class="is-internal-link is-valid-page" target="_blank">Duet 3 Motor 23CL</a>
- <a href="/Duet3D_hardware/Duet_3_family/INDX_Toolboard" class="is-internal-link is-valid-page" target="_blank">INDX Toolboard</a>

Note: The driver must be configured in closed loop mode (see <a href="/User_manual/Reference/Gcodes/M569" class="is-internal-link is-valid-page" target="_blank">M569</a> D parameter).

## M569.6: Execute closed loop tuning move

Perform a <a href="/User_manual/Tuning/Duet_3_1HCL_tuning#runtime-tuning" class="is-internal-link is-valid-page" target="_blank">runtime tuning manoeuvre</a> with a closed loop drive.

### Parameters

- **Pnn** Motor driver number
- **Vnn** Tuning move to perform

### Description

**Warning: Duet firmware currently only supports tuning one driver at a time. This means that when tuning a multi-driver axis, one driver will move and the other(s) will not. If attempting to tune a multi-driver axis, please take appropriate mitigation to ensure the axis doesn't become stressed/misaligned when only one driver moves.**

The <a href="/User_manual/Tuning/Duet_3_1HCL_tuning" class="is-internal-link is-valid-page" target="_blank">closed-loop tuning page</a> lists the available tuning moves.

### Examples

\

``` cblock
M569.6 P50.0 V1 ; conduct polarity detection and zeroing move on closed loop driver on HCL board at address 50.
M569.6 P51.0 V2 ; conduct magnetic encoder calibration move on closed loop driver on HCL board with magnetic encoder at address 51.
```

### Notes

Supported for drivers attached to:

- <a href="/Duet3D_hardware/Duet_3_family/Duet_3_Expansion_1HCL" class="is-internal-link is-valid-page" target="_blank">Duet 3 Expansion 1HCL boards</a>
- <a href="/Duet3D_hardware/Duet_3_family/Duet_3_Motor_23CL" class="is-internal-link is-valid-page" target="_blank">Duet 3 Motor 23CL</a>
- <a href="/Duet3D_hardware/Duet_3_family/INDX_Toolboard" class="is-internal-link is-valid-page" target="_blank">INDX Toolboard</a>

## M569.7: Configure motor brake port

### Parameters

- **Pn.n** Motor CAN board address (if applicable) and driver number
- **C"port"** Port name of the brake control port. **The port must be on the same CAN board as the driver.** The CAN address does not need to be specified in the port name, but if it is then it must be the same as the driver CAN address. In RRF3.5 and later, when this parameter is present the delay between brake on and motor off is set to the default value unless the S parameter is present.
- **Snnn** (optional, RRF 3.5 and later only) Delay in milliseconds between de-energising the brake solenoid (to activate the brake) and disabling the driver when M18 or M84 is used to turn off the motor. This is to allow the brake to engage fully before the motor current is turned off. The default is 100ms when the C parameter is given. For drivers on the main board the maximum is 999ms.
- **Vnn** (optional, supported in RRF 3.5 and later on EXP1HCL and M23CL that accept 48V VIN) Brake voltage. If the VIN voltage is or rises above this value, PWM will be used to reduce the average brake voltage to this value. Caution: use this option only in conjunction with a port that supports PWM! All Duet 3 OUT ports support PWM.

### Examples

\

``` cblock
M569.7 P40.0 C"out1"    ; driver 0 on board 40 uses port out1 on board 40 to control the brake
M569.7 P0.2 C"out9" S20 ; driver 2 on mainboard uses port out9 to control the brake, with 20ms delay
```

### Notes

- When the motor driver is enabled, the specified output port will be turned on at the same time to release the brake. When the motor driver is disabled, the output port will be turned off. Idle current mode does not count as disabled.
- After M569.7 is executed, the port will be initially off. Therefore, M569.7 should be executed before the motor is first enabled.
- As long as the brake solenoid max current draw is \<2A and it is rated for the VIN voltage used, it can be directly controlled by OUT pins (Duet 3) or FAN pins (Duet 2) which have flyback diodes, at VIN voltage (not using 5V/12V onboard regulator).
- If the current required is \>2A, a heater output can be used. However, you must add a flyback diode in parallel with the brake solenoid.

## M569.8: Read motor force via secondary CAN bus

*Supported only on Duet 3 MB6HC and MB6XD boards with ODrives connected to the second CAN bus and Hangprinter kinematics configured*

### Parameters

- **Pn.n** Motor CAN board address and driver number

## M569.9: Configure driver sense resistor and maximum current

*Supported by the STM port of RRF only*

### Parameters

- **Pn.n** Motor CAN board address (if applicable) and driver number
- **Rnnnn** Driver current sense resistor value in ohms
- **Snnnn** Driver maximum current limit in amperes

### Examples

\

``` cblock
M569.9 P0.1 R0.075 S4.4   ; driver 1 on the main board has a 0.075 Ohm sense resistor and will have the maximum current setting limited to 4.4A
```

### Notes

This command is available on boards running the STM32 port of RepRapFirmware (version 3.4.2_102 and later). It can be used to inform the firmware of the TMC driver sense resistor and maximum current limit used by driver modules that have non-standard values.

## M570: Configure heater fault detection

RRF 3.5 and later

RRF 3.4.0 to 3.4.3

RRF 3.3 and earlier

- **Hnnn** Heater number
- **Pnnn** Time in seconds for which a temperature anomaly must persist on this heater before raising a heater fault (default 5 seconds)
- **Tnnn** Permitted temperature excursion from the setpoint for this heater (default 15C)
- **Rn** (RRF 3.5 and later only) Maximum number of consecutive temperature reading failures before a heater fault is raised. The default is 3, which guarantees that a fault will be raised within one second of a sensor becoming disconnected or shorted. Using R0 will result in a heater fault being raised immediately when a sensor fails to deliver a sensible reading, but will make the system more likely to report spurious failures if the sensor or its wiring is subjected to electrical interference or ESD.

The actions taken on a heater fault, after the heater is shut down, are now handled by the <a href="/User_manual/RepRapFirmware/Events" class="is-internal-link is-valid-page">event system</a>.

- **Hnnn** Heater number
- **Pnnn** Time in seconds for which a temperature anomaly must persist on this heater before raising a heater fault (default 5 seconds)
- **Tnnn** Permitted temperature excursion from the setpoint for this heater (default 15C)

The actions taken on a heater fault, after the heater is shut down, are now handled by the <a href="/User_manual/RepRapFirmware/Events" class="is-internal-link is-valid-page">event system</a>.

**Parameters for RepRapFirmware 1.15e to 3.3**

- **Hnnn** Heater number
- **Pnnn** Time in seconds for which a temperature anomaly must persist on this heater before raising a heater fault (default 5 seconds)
- **Tnnn** Permitted temperature excursion from the setpoint for this heater (default 15C)
- **Snnn** (RRF versions between 1.20 and 3.3 inclusive only) Integer timeout in minutes (can be set to 0) for print to be cancelled after heater fault. If the S parameter timeout occurs (which only happens if an SD print is in progress), RRF will also try to turn off power via the PS_ON pin.

**Parameters for RepRapFirmware 1.14 and earlier**

- **Snnn** Heater timeout (in seconds)

### Order dependency

When using RepRapFirmware 3 the M570 command must come later in config.g than the M950 command that creates the heater specified in the H parameter.

### Examples

\

``` cblock
M570 H1 P4 T15 ; An anomaly on heater 1 must persist for 4 seconds, and must be greater or less than 15C from the setpoint, to raise a heater fault.
```

### Notes

**Warning!** Heating fault detection is provided to reduce the risk of starting a fire if a dangerous fault occurs, for example if the heater cartridge or thermistor falls out of the heater block. You should carefully consider sensible values for the detection time or permitted temperature excursion. Setting them incorrectly will reduce the protection. Also note that this protection should not be relied upon exclusively. Protection against fire should be provided external to the operation of the firmware as well (fuses, fire detection, do not print unattended etc.)

For further details about heater fault handling see <a href="/User_manual/Troubleshooting/Heater_faults" class="is-internal-link is-valid-page">Heater faults and how to avoid them</a>

## M571: Set output on extrude

### Parameters

- **Snnn:nnn** Output value. In RepRapFirmware 3.7.1 and later the optional second value is the output value of the retraction port; if only one value is given it is used for both ports
- **Fnnn** Output PWM frequency (RepRapFirmware 1.17 and later; deprecated in 3.2 and later; not available in 3.5.0 and later)
- **Qnnn** Output PWM frequency (RepRapFirmware 3.2 and later; not used in 3.6.0 and later)
- **Pnnn:nnn** (RepRapFirmware 3.6.0 and later) GpOut port number to use. In RepRapFirmware 3.7.1 and later an optional second GpOut port number is turned on while any extruder retracts. -1 means no port. If only one port number is given, no retraction port is used
- **P"pin-name"** (RepRapFirmware 3.0 to 3.5.x) Name of the pin to use

### Examples

\

``` cblock
; RRF 3.7.1 and later
M950 P3 C"io4.out"       ; GpOut port 3 drives the extrude valve
M950 P4 C"io5.out"       ; GpOut port 4 drives the retract valve
M571 P3:4 S1             ; port 3 on while extruding, port 4 on while retracting
M571 P3:3 S0.5:0.8       ; one port, 50% PWM while extruding and 80% while retracting
; RRF 3.6.0 and later
M950 P3 C"io4.out"       ; set io4.out pin (PWM capable on 6HC) to GPIO port 3
M571 P3 S0.5             ; turn on GpOut port 3 at 50% PWM while extrusion is commanded
; RRF 3 up to 3.5.x
M571 P"io4.out" S0.5 ; turn on io4.out output at 50% PWM while extrusion is commanded
```

### Description

This turns the controlled pin output on whenever forward extrusion is being done by any extruder, and turns it off when no forward extrusion is taking place. The output could control a fan or a stirrer or anything else that needs to work just when extrusion is happening. The S parameter sets the value of the PWM to the output. 1.0 means the output is fully on when forward extrusion is taking place and off at other times. With 0.0 or a negative value M571 does not drive the output at all.

In RepRapFirmware 3.7.1 and later a second port can be given that is turned on whenever any extruder retracts and off at other times, for example to drive a retract valve. If both ports are the same, that port is on during both extrusion and retraction, with the PWM value given for each. A move in which one extruder extrudes and another retracts turns both outputs on.

### Notes

RRF 3.x and later

RRF 1.x and 2.x

- In RepRapFirmware 3.6.0 and later you specify the GpOut port number using the P parameter. The port must previously have been created using the <a href="/User_manual/Reference/Gcodes/M950" class="is-internal-link is-valid-page">M950</a> command and must be on the main board.
- In RepRapFirmware 3.0 to 3.5.x you specify the pin name using the P parameter.
- The outputs are switched by a separate task, so they change up to about 2ms after the move has started.
- When input shaping is used, a move that is not shaped, such as a retraction, starts only when the shaping of the previous move has finished. Both outputs are off during this gap, which typically lasts some tens of milliseconds.
- Only moves of the first motion system switch the outputs.
- In RepRapFirmware 3.7.1 and later, the outputs are turned off at the end of the last move, also when an endstop or an emergency pause stops a move early, when M571 assigns a different port, and on an emergency stop. Extrusion or retraction that the cold extrusion check prevents does not switch them.

- For RepRapFirmware 1.x and 2.x, pin numbers are the same as in the M42 and M280 commands. The pin you specify must not be in use for anything else, so if it is normally used as a heater you must disable the heater first using M307, or if it is used for a fan you must disable the fan using M106 with the I-1 parameter.
- RepRapFirmware 1.20 and later do not default to using the FAN0 output, so you must send M571 with a P parameter at least once to define the pin that you wish to use.
- In RepRapFirmware 1.17 and later you can use the P parameter to change the pin used and set the PWM frequency. Defaults to using the FAN0 output.

## M572: Set or report extruder pressure advance

### Parameters

- **Dnnn** Extruder number(s). If the D parameter is not given, the extruders of the current tool are used.
- **Snnn** or **Snnn:nnn** Pressure advance amount (in seconds) to use for that extruder or extruders (two values are allowed only in RRF 3.7.0 and later)
- **Lnnn** Pressure advance distance at which to switch from the first S value to the second (RRF 3.7.0 and later). Required when two S values are given.

### Examples

\

``` cblock
M572 D0 S0.1          ; set extruder 0 pressure advance to 0.1 seconds
M572 D0:1:2 S0.2      ; set extruder 0, 1 and 2 pressure advance to 0.2 seconds (RepRapFirmware 1.20 and later)
M572 D0 S0.9:0.1 L5.0 ; set extruder 0 pressure advance to 0.9 seconds reducing to 0.1 seconds above 5mm pressure advance distance (RepRapFirmware 3.7.0 and later)
```

### Description

This sets the pressure advance coefficient (S parameter) for the specified extruder (D parameter). Only one S value (or, in RRF 3.7.0 and later, one pair of S values for two-slope pressure advance) is allowed. If you wish to set different pressure advance for different extruders, use multiple M572 commands.

Pressure advance causes the extruder drive position to be advanced or retarded during printing moves by an additional amount proportional to the rate of extrusion. At the end of a move when the extrusion rate is decreasing, this may result in the extruder drive moving backwards (i.e. retracting). Therefore, if you enable this feature, you may need to reduce the amount of retraction you use in your slicing program to avoid over-retraction.

### Notes

- If you configure Input Shaping, you will need to retune your Pressure Advance. It is recommended to first tune Input Shaping, then Pressure Advance, then Retraction.
- When upgrading to RRF 3.6.0, when input shaping is used, pressure advance may need to be reduced compared to 3.5.x firmware.
- When enabling and configuring pressure advance, the extruder acceleration (<a href="/User_manual/Reference/Gcodes/M201" class="is-internal-link is-valid-page">M201</a> E parameter) has to be limited to the allowable instantaneous speed change of the extruder (aka jerk) in mm/s, divided by pressure advance (M572 S parameter) in seconds. Note <a href="/User_manual/Reference/Gcodes/M566" class="is-internal-link is-valid-page">M566</a> reports jerk in mm/min, <a href="/User_manual/Reference/Gcodes/M205" class="is-internal-link is-valid-page">M205</a> reports jerk in mm/s. For example, if a machine used extruder jerk of 50mm/s (3,000mm/min) at a PA of 0.02s, maximum extruder acceleration would be 50 / 0.02 = 2,500mm/s^2.
- For more details such as tuning the value, see <a href="/User_manual/Tuning/Pressure_advance" class="is-internal-link is-valid-page" target="_blank">Pressure advance</a>.
- RRF 3.7.0 and later support two-slope pressure advance, where one value of pressure advance is used at low speeds and a different (normally lower, or zero) value is used at high speeds. The changeover occurs when the pressure advance distance exceeds the L parameter, or equivalently when the extrusion speed in mm/sec exceeds the L parameter divided by the first S parameter.
- In RRF 3.7.0 and later the pressure advance settings of each extruder are reported in object model field `move.extruders[].pressAdv`, which has fields `k0` (first S value), `k1` (second S value) and `d` (L value, or null if single-slope pressure advance is configured). Field `move.extruders[].pressureAdvance` is obsolete; its value is the same as `k0`.
- M572 without an S parameter reports the pressure advance of each extruder. In RRF 3.7.0 and later an extruder that uses two-slope pressure advance is reported as the first S value, the second S value and the L value, in brackets and separated by spaces.

## M573: Report heater PWM

*Not supported in RRF 3.4 and later.*

### Parameters

- **Pnnn** Heater number

### Examples

\

``` cblock
M573 P1
```

### Description

This gives a running average (usually taken over about five seconds) of the PWM to the heater specified by the P field. If you know the voltage of the supply and the resistance of the heater this allows you to work out the power going to the heater. Scale: 0 to 1.

In RRF 3.4 and later, if you need to find the average heater PWM, you can query the object model instead. The recommended replacement for M573 P1 is:\
`echo heat.heaters[1].avgPwm`

## M574: Set endstop configuration

M574 - RepRapFirmware 3

M574 - RepRapFirmware 2.x and earlier

##### Parameters

- **Xnnn** Position of X endstop: 0 = none, 1 = low end, 2 = high end.
- **Ynnn** Position of Y endstop: 0 = none, 1 = low end, 2 = high end.
- **Znnn** Position of Z endstop: 0 = none, 1 = low end, 2 = high end.
- **Ennn** Extruder number (RRF 3.7.0 and later). Binds a general purpose input port as the filament endstop for that extruder: the P parameter gives the number of an input port created by M950 J. P-1 reverts the extruder to motor stall detection (the default). Cannot be combined with axis parameters in the same command.
- **P"pin_name"** Defines the pin name(s) that the endstop(s) for the specified axis are connected to, see <a href="/User_manual/RepRapFirmware/Migration_RRF2_to_RRF3#pin-names" class="is-internal-link is-valid-page" target="_blank">Pin Names</a>. Needed when S=1. May need `!` before pin name to invert signal, or `^` to enable the pullup resistor, for example on the Duet 2 expansion header if using the pins directly without a DueX5.
- **Snnn** 1 = switch-type (e.g. microswitch) endstop input, 2 = Z probe (when used to home an axis other than Z), 3 = single motor load detection, 4 = multiple motor load detection, 5 = encoder position error (see Notes).
- **Knnn** Optional Z probe number (3.5 or later, only for S2, defaults to 0)

##### Order dependency

This command must be later in config.g than the M584 command that creates additional axes, or axes that have multiple motors and endstops. An M574 command with the E parameter must be later in config.g than the M950 J command that creates the input port it refers to.

##### Examples

\

``` cblock
M574 X1 S1 P"io1.in"  ; configure active high endstop switch for low end on X (Duet 3)
M574 Y2 S1 P"!io2.in" ; configure active low endstop switch for high end on Y (Duet 3)
M574 Z1 S1 P"e0stop"  ; configure active high endstop switch for low end on Z (Duet 2)
M574 U1 S2            ; configure Z-probe endstop for low end on U
M574 V2 S3            ; configure sensorless endstop for high end on V
M574 E0 P2            ; use GP input 2 (created by M950 J2) as the filament endstop for extruder 0
M574 E0 P-1           ; revert extruder 0 to motor stall detection
```

To use two Z motors using independent homing switches, declare two Z motors in M584, then declare two pins for Z endstops in a single M574 command. Example\
\

``` cblock
M584 X0 Y1 Z2:3 E4
M574 Z1 S1 P"io2.in+io3.in" ; Z axis with two motors, individual min endstops, active high
```

The order of endstop switch pin names in M574 must match the order of Z motor driver numbers in M584. When homing Z, RRF3 homes the motors of the axis at the same time, independently to their defined endstops. See <a href="/User_manual/Connecting_hardware/Z_probe_auto_levelling#axis-levelling-using-endstops" class="is-internal-link is-valid-page" target="_blank">Axis levelling using endstops</a>.

##### Notes

- In RRF3, the M574 command allows for more flexibility than in RRF2. This includes supporting axes defined with multiple motors and multiple endstops (one per motor), use of non-default endstop inputs, and re-assigning endstop inputs.
- Use a separate M574 command for each axis. For historical reasons, RRF currently allows multiple endstops to be declared using M574 in some situations, but this facility may be withdrawn in future versions.
- For endstop types other than stall detection, parameter **P** gives the pin name(s) for the endstop(s) for the specified axis. If the number of pins matches the number of motors assigned to that axis, motors will be stopped individually when their endstop switches trigger.
- For active low endstops, use type S1 and invert the input by prefixing the pin name with '!', for example `M574 X1 S1 P"!io1.in"`. Invert the input when using an NPN output normally-open inductive or capacitive sensor, or using a normally-open switch (not recommended, use a normally-closed switch instead).
- The S2 option of M574 is intended for use only when axes other than Z are using the Z probe for homing. The only printers known to do this are the RepRapPro Ormerod, Huxley Duo, and Mendel Tricolour machines. When using the Z probe to home Z, M574 Z has no bearing on the probe setup or usage.
- A Z probe and a Z endstop (e.g. a switch) can both be configured at the same time. G30 commands will use the probe setup with M558, and G1 H1 Z moves use the endstop configured with M574 Z.
- Endstop type S4 means use motor stall detection (like S3) but if there are multiple motors dedicated to a single axis, stop each one individually as it stalls. S3 means use motor stall detection but if there are multiple motors dedicated to a single axis, stop all those motors when the first one stalls.
- Endstop type S5 (RRF 3.7.0 and later) homes against the encoder of a driver on a CAN-connected board, instead of against the driver's StallGuard feature. It triggers when the motor falls behind the commanded position by the first value of the M569.1 E parameter, measured in full motor steps. Because it compares the distance commanded with the distance the encoder measured, it works whether the driver is in open loop, closed loop or assisted open loop mode, it needs no tuning, M915 does not apply to it, and there is no minimum speed for the homing move. All motors of the axis are stopped when the first one triggers.
- Pullup resistors on Duet 2/DueX5 inputs should be configured for connecting digital inputs (like a switch, BLTouch, etc.) only on inputs not labelled "n"Stop (xstop, ystop etc.).
- When a filament endstop is bound to an extruder (E and P parameters, RRF 3.7.0 and later), a G1 H1 or G1 H4 extruder-only move stops when the input reads active during positive extrusion, or inactive during negative extrusion, so the same input terminates both filament loading and unloading moves. Extruders without a bound input use motor stall detection as before. `M574 E0` without P reports the current binding, and M574 without parameters lists all of them.
- To un-configure an endstop and free up any associated input pins, set the endstop position of that axis to 'none'. For example, `M574 X0` will delete the X endstop and free up any inputs that it was using.

##### Parameters

- **Xnnn** Position of X endstop: 0 = none, 1 = low end, 2 = high end.
- **Ynnn** Position of Y endstop: 0 = none, 1 = low end, 2 = high end.
- **Znnn** Position of Z endstop: 0 = none, 1 = low end, 2 = high end.
- **E** Select extruder endstops to define active high or low (RepRapFirmware 1.16 and earlier only)
- **Snnn** Endstop type: 0 = active low endstop input, 1 = active high endstop input, 2 = Z probe, 3 = motor load detection

##### Order dependency

If this command refers to any axes other than X, Y and Z then it must be later in config.g than the M584 command that creates those additional axes.

##### Examples

\

``` cblock
M574 X1 Y2 Z0 S1 ; X endstop at low end, Y endstop at high end, no Z endstop, all active high
```

##### Notes

This defines the type of endstop switch or opto sensor that the printer has for each axis: 0 = none, 1 = low end, 2 = high end. The optional S parameter defines whether the endstop input is active high (S1, the default) or low (S0). A normally-closed endstop switch wired in the usual way produces an active high output (S1).

The S2 and S3 options are supported in firmware 1.20 and later.

This is intended for use with boards that provide a single endstop input for each axis that may be used for either a high or a low end endstop, such as the Duet. On delta printers, the XYZ parameters refer to the towers and the endstops should normally all be high end (i.e. at the top of the towers).

If you have more than one homing switch for an axis because you want to home multiple motors driving that axis individually, you will need to split them into separate axes during homing, and home those axes together. See <a href="/User_manual/Connecting_hardware/Z_probe_auto_levelling#axis-levelling-using-endstops" class="is-internal-link is-valid-page" target="_blank">Axis levelling using endstops</a>.

In RepRapFirmware 1.16 and earlier, the M574 command with E parameter was used to specify whether a Z probe connected to the E0 endstop input produces an active high (S1) or active low (S0) output. In RepRapFirmware 1.17 and later, use the I parameter of the M558 command instead.

## M575: Set serial comms parameters

This sets the communications parameters of the serial comms channel specified by the P parameter.

### Parameters

- **Pnnn** Serial channel number
- **Bnnn** Baud rate, default 57600 (same as the default PanelDue baud rate)
- **C"port_name"** Port name for Transmit/Receive control of the RS485 transceiver when the mode is Device and you are using it for Modbus RTU (S7). Not required when running on Duet hardware with a built-in RS485 transceiver. Not required if the transceiver module does automatic transmit/receive switching (note that such transceivers may not work with some Modbus devices).
- **Snnn** Mode: 0 = PanelDue; 1 (default) = PanelDue mode, checksum or CRC required; 2 = raw mode; 3 = raw mode with checksum or CRC required; 4 = PanelDue mode, CRC required; 5 = disabled; 6 = raw mode, CRC required; 7 = Device, e.g. Modbus or raw UART (if supported).
- **Fn** Selects number of data bits and parity (optional, supported in RRF 3.7.0 and later). Only applied when the port is in Device mode. 0 = 8 data bits, no parity bit (default); 1 = 8 data bits, even parity; 2 = 8 data bits, odd parity.

### Examples

\

``` cblock
;RRF 3.7 and later
M575 P2 B57600 S1 ; sets first auxiliary port (io0 on Duet 3) to PanelDue mode
M575 P3 B9600 S7 ; sets second auxiliary port (io1 on Duet 3) to Device mode (e.g. for Modbus)
;RRF 3.6 and earlier
M575 P1 B57600 S1 ; sets first auxiliary port (io0 on Duet 3) to PanelDue mode
M575 P2 B9600 S7 ; sets second auxiliary port (io1 on Duet 3) to Device mode (e.g. for Modbus)
```

### Notes

- **P parameter** (RRF 3.7 and later)\
  All Duet 3 main boards now provide two CDC channels over USB. This means that in M575 commands, device 1 is now the second USB CDC device, device 2 is the first serial port, and device 3 is the second serial port.

  - P0 specifies the main serial interface, typically a USB port.
  - P1 specifies the second serial interface, typically a USB port.
  - P2 specifies an auxiliary serial port (for example, the port used to connect a PanelDue, usually io0 on Duet 3)
  - P3 specifies a second auxiliary port if there is one (for example, the port used for RS485, usually io1 on Duet 3)

- **P parameter** (RRF 3.6 and earlier)

  - P0 specifies the main serial interface, typically a USB port.
  - P1 specifies an auxiliary serial port (for example, the port used to connect a PanelDue, usually io0 on Duet 3)
  - P2 specifies a second auxiliary port if there is one (for example, the port used for RS485, usually io1 on Duet 3)

- The **B parameter** is the required baud rate (this parameter is ignored if the port is a true USB port).

- The **S parameter** defines the mode. Modes 2 and 3 are supported in RRF 3.01 and later. Modes 4 and 6 are supported in RRF 3.4 and later. Mode 5 is supported in RRF 3.6 and later. Mode 7 is supported by RRF 3.6 and later on some boards.

- The auxiliary serial ports remain disabled until enabled using M575.

- In RRF 3.6.0 and later, the USB port can now be switched into PanelDue mode using M575.

- Details of the CRC calculation are outlined in the <a href="/User_manual/Reference/Gcodes#crc" class="is-internal-link is-valid-page" target="_blank">GCode Structure</a> section above

- For more information on connecting RS485/Modbus devices, see <a href="/User_manual/Connecting_hardware/RS485_Modbus" class="is-internal-link is-valid-page" target="_blank">Connecting RS485 and Modbus RTU devices</a>

#### PanelDue mode vs Raw mode

PanelDue mode is more resistant to interference and lost data because of the JSON structure and associated field identifiers, and makes it easier to distinguish the responses to particular commands from other data.

Here is an example of the M114 command and response sent in PanelDue mode:\
\

``` cblock
M114
{"seq":6,"resp":"X:10.000 Y:50.000 Z:1.000 U:0.000 E:0.000 E0:0.0 E1:0.0 Count 4800 4000 400 4000 Machine 10.000 50.000 1.000 0.000 Bed comp 0.000\n"}
```

Here is an example of the same command in raw mode:\
\

``` cblock
M114
X:10.000 Y:50.000 Z:1.000 U:0.000 E:0.000 E0:0.0 E1:0.0 Count 4800 4000 400 4000 Machine 10.000 50.000 1.000 0.000 Bed comp 0.000
```

## M576: Set SPI comms parameters

*Supported in RRF 3.4 and later in SBC mode.*\
This sets the communications parameters of the SPI channel.

### Parameters

- **Snnn** Maximum delay between full SPI transfers (in ms, defaults to 25ms, maximum 4000ms)
- **Fnnn** Maximum delay between full SPI transfers when a file is open (in ms, defaults to 5ms, support for F parameter removed from RRF 3.7 and later)
- **Pnnn** Number of events required to skip the delay (defaults to 4)
- **Bnnn** Burst mode window (in ms, defaults to 50, RRF 3.7 and later). After an expression evaluation, variable assignment or macro request RRF keeps transfers going at the burst delay for this long
- **Dnnn** Delay between full SPI transfers in burst mode (in ms, defaults to 2, RRF 3.7 and later)

## M576.1: Switch SBC connection to USB

*Supported in RRF 3.7 and later in SBC mode, on Duet 3 MB6HC, MB6XD and Mini 5+.*\
This switches the USB channel that the command is received on to the SBC protocol, so that the SBC connection uses that USB channel instead of SPI.

### Parameters

- **Pnnn** SBC protocol version. This must be the protocol version that RRF uses (7 in RRF 3.7.0), otherwise RRF reports "Unsupported protocol version". DSF sends the correct value.

### Notes

- DSF 3.7 sends `M576.1 P7` when the board has started in SBC mode (no SD card) and no SBC is connected over SPI. You do not need to send it yourself.
- The command always switches to USB, and must be received on a USB channel.
- RRF reports an "Unsupported protocol version" error if the SBC is already connected or if the P parameter is missing.
- This is not a user command. It is sent automatically by DSF.

## M577: Wait until endstop is triggered

Wait for an endstop switch to be triggered or an input to become active.

RepRapFirmware 3.01 and later

RepRapFirmware 3.0

RepRapFirmware 2.x and earlier

##### Parameters

- **Sn** Desired endstop or input level: 1 = triggered/active (default), 0 = not triggered/inactive
- **X, Y, Z, U, V, W, A, B, C, D** Axis endstop to wait for
- **Pnnn** Input pin number to wait for (see <a href="/User_manual/Reference/Gcodes/M950" class="is-internal-link is-valid-page" target="_blank">M950</a> with J parameter)

##### Order dependency

If M577 uses an input pin number, M577 must come after the <a href="/User_manual/Reference/Gcodes/M950" class="is-internal-link is-valid-page" target="_blank">M950</a> command that defines the input pin number.

##### Examples

\

``` cblock
M577 X S0  ; wait until X endstop is not triggered

M950 J2 C"!io3.in" ; define input pin number 2
M577 P2 ; wait until the io3.in input is low
```

##### Parameters

- **P"nnn"** Specifies one or more pin names, see <a href="/User_manual/RepRapFirmware/Migration_RRF2_to_RRF3#pin-names" class="is-internal-link is-valid-page" target="_blank">Pin Names</a>

##### Examples

\

``` cblock
M577 P"!xstop+!e0stop" ; wait until the X and E0 endstop inputs are both low
```

##### Notes

Use the P parameter to specify one or more pin names. The pin(s) do not need to be exclusively used by M577; for example, it is permitted to specify the name of a pin that has already been declared as used by an endstop switch in an M574 command.

The command waits for a high input level. To wait for a low input level, invert the pin name by prefixing "!".

##### Parameters

- **Snnn** Desired endstop level
- **Xnnn** Select X axis endstop
- **Ynnn** Select Y axis endstop
- **Znnn** Select Z axis endstop
- **Ennn** Select extruder drive endstop

##### Examples

\

``` cblock
M577 E0 S1
```

Wait for an endstop switch to be pressed. The example above will wait until the first extruder endstop is triggered.

The following trigger types may be selected using the 'S' parameter:

0: Endstop not hit\
1: Low endstop hit\
2: High endstop hit\
3: Near endstop (only Z probe)

## M578: Fire inkjet bits

*This command is not supported in RRF 3.5 and later. In earlier versions it is not enabled unless the SUPPORT_INKJET feature is enabled when the firmware is built.*

### Parameters

- **Pnnn** Inkjet head number
- **Snnn** Bit pattern

### Examples

\

``` cblock
M578 P3 S5
```

This fires inkjet head 3 (the P field) using the bit pattern specified by the S field. In the example shown, it would fire bits 101.

### Notes

If the P parameter is omitted, inkjet 0 is assumed.

This is a version of the M700 command used by <a href="http://reprap.org/wiki/Inkshield" class="is-external-link" target="_blank" rel="noreferrer">Inkshield</a>.

An alternative way of controlling inkjets would be to use the P parameter on the <a href="/User_manual/Reference/Gcodes/G1" class="is-internal-link is-valid-page" target="_blank">G1</a> command, in conjunction with the <a href="/User_manual/Reference/Gcodes/M670" class="is-internal-link is-valid-page" target="_blank">M670</a> command.

## M579: Scale Cartesian axes

On a Cartesian RepRap you can get prints exactly the right size by tweaking the axis steps/mm using the <a href="/User_manual/Reference/Gcodes/M92" class="is-internal-link is-valid-page" target="_blank">M92</a> GCode. But this does not work so easily for Delta and other RepRaps for which there is cross-talk between the axes. This command allows you to adjust the X, Y, and Z axis scales directly. So, if you print a part for which the Y length should be 100mm and measure it and find that it is 100.3mm long then you set Y0.997 (= 100/100.3).

### Parameters

- **Xnnn** Scale factor for X axis
- **Ynnn** Scale factor for Y axis
- **Znnn** Scale factor for Z axis
- **U, V, W, A, B, C** Scale factors for additional axes

### Examples

\

``` cblock
M579 X1.0127 Y0.998
```

### Notes

On a suitably configured IDEX printer, a scaling factor of -1 for the U axis can be used to turn a ditto print into a mirror image print.

## M581: Configure external trigger on inputs and/or endstops

RepRapFirmware 3.01 and later

RepRapFirmware 3.0

RepRapFirmware 2.x and earlier

##### Parameters

- **Tnn** Logical trigger number to associate the input(s) with, from zero up to a firmware-specific maximum
- **R** Enable condition:
  - R-1 (disable the trigger)
  - R0 (trigger at any time, default for a newly-created trigger)
  - R1 (trigger only when printing a file from SD card)
  - R2 (only when not printing a file from SD card, supported in RRF 3.2 and later)
- **P** Specify one or more input pin numbers that you created using M950 with the J parameter, or -1 to delete the trigger
- **X**, **Y**, **Z** or any other axis letter(s): axes whose endstop switches are to cause the trigger
- **S** Whether trigger occurs on an inactive-to-active edge of the inputs specified by the P and axis letter parameters (S1, default), active-to-inactive edge (S0), or ignores that input (S-1).
- **Kn** Action when the trigger fires (RRF 3.7.1 and later): K0 emergency stop, K1 pause the print, K2 run the macro file sys/trigger#.g, K3 feed hold, K4 feed hold and abort. If K is not given, trigger 0 uses K0, trigger 1 uses K1 and all other triggers use K2.

##### Examples

\

``` cblock
M581 T2 P0:3 S1 R1 ; invoke trigger 2 when an inactive-to-active edge is detected on input 0 or input 3 and a file is being printed from SD card
M581 T3 X Y S1     ; invoke trigger 3 when the X or Y endstop switch is triggered
M581 T2 P-1        ; don't invoke trigger 2 on any input change any more
M581 T4 P2 S1 K3   ; start a feed hold when an inactive-to-active edge is detected on input 2 (RRF 3.7.1 and later)
```

##### Notes

- The T parameter is always required.
- The S parameter is ignored if there is no P parameter and no axis letter parameter(s).
- If no P, R, K or axis letter parameter is provided, the action, trigger inputs and edge polarities for that trigger number are reported.
- Otherwise, if the P-1 parameter is provided, the trigger is deleted and any additional parameters are ignored.
- Otherwise, any inputs specified by the P parameter and/or axis endstops specified by axis letter parameters are added to the conditions that cause that trigger with the polarity specified by the S parameter
- If the R parameter is provided then the trigger enable condition is updated.
- If the K parameter is provided then the trigger action is updated. Deleting a trigger with P-1 resets its action to the default.
- In RRF 3.7.1 and later the K parameter selects what a trigger does. K0 causes an emergency stop as if M112 had been received. K1 causes the print to be paused as if M25 had been received; it is ignored if no print is in progress, if the print is already paused or while a feed hold is active. K2 causes the macro file sys/trigger#.g to be executed. K3 starts a feed hold as if M25.1 had been received and K4 a feed hold and abort as if M25.1 S1 had been received; neither runs a macro file. K0, K4 and K3 triggers are acted on as soon as they are detected, in that order. Polling for further K1 and K2 trigger conditions is suspended until the trigger macro file has been completed. RepRapFirmware does not wait for all queued moves to be completed before executing the macro, so you may wish to use the M400 command at the start of your macro file. If several K1 or K2 triggers are pending, the one with the lowest trigger number takes priority.
- In RRF 3.7.0 and earlier there is no K parameter: trigger number 0 causes an emergency stop, trigger number 1 pauses the print and any other trigger number runs sys/trigger#.g. T0 and T1 cannot be overridden with trigger files there. In RRF 3.7.1 and later use K2 to make trigger 0 or 1 run sys/trigger0.g or sys/trigger1.g.
- While the input of a K3 trigger is still active, M24 does not release the feed hold.
- See <a href="/User_manual/RepRapFirmware/RepRapFirmware_overview#firmware-configuration-limits" class="is-internal-link is-valid-page">Firmware configuration limits</a> for the number of triggers each Duet board and firmware version supports.
- **Warning**: if executed during a job and more than one line long, the GCode within the trigger file may be executed between later commands from the job. Bounding the trigger file with M25 and M24 may help, but this will cause warnings if the trigger happens outside of a job. The use of M25/M24 will cause the execution of pause and resume system macros.

For examples, see <a href="/User_manual/Tuning/Triggers" class="is-internal-link is-valid-page" target="_blank">Using triggers to control the Duet</a> and <a href="/User_manual/Connecting_hardware/IO_E_stop" class="is-internal-link is-valid-page" target="_blank">Connecting an emergency stop</a>.

##### Parameters

- **P** Specify one or more pin names, see <a href="/User_manual/RepRapFirmware/Migration_RRF2_to_RRF3#pin-names" class="is-internal-link is-valid-page" target="_blank">Pin Names</a>
- **Tnn** Logical trigger number to associate the endstop input(s) with, from zero up to a firmware-specific maximum
- **C** Condition: whether to trigger at any time (C0, default) or only when printing a file from SD card (C1)

##### Examples

\

``` cblock
M581 P"e0stop+e1stop" T2 C1 ; invoke trigger 2 when a rising edge is detected on the E1 or E2 endstop input and a file is being printed from SD card
M581 P"nil" T2              ; don't invoke trigger 2 on any input change any more
```

##### Notes

- Use the P parameter to specify one or more pin names. Use P"nil" to disable that trigger number.
- The pin(s) do not need to be exclusively used by M581; for example, it is permitted to specify the name of a pin that has already been declared as used by an endstop switch in an M574 command.
- The S parameter used in RRF2.x is removed. The command waits for a low-to-high input transition. To wait for a high-to-low transition, invert the pin name using '!'.
- When M581 is executed, if the T parameter is present but the other parameters are omitted, the trigger inputs and edge polarities for that trigger number are reported. Otherwise, the specified inputs and their polarities are added to the conditions that cause that trigger.
- Trigger number 0 causes an emergency stop as if M112 had been received. Trigger number 1 causes the print to be paused as if M25 had been received. Any trigger number \# greater than 1 causes the macro file sys/trigger#.g to be executed. Polling for further trigger conditions is suspended until the trigger macro file has been completed. RepRapFirmware does not wait for all queued moves to be completed before executing the macro, so you may wish to use the M400 command at the start of your macro file. If several triggers are pending, the one with the lowest trigger number takes priority.
- **Warning**: if executed during a build process and more than one line long, the GCode within the trigger file may be executed between later commands from the build file. Bounding the trigger file with M25 and M24 may help, but this will cause error warnings if the trigger happens outside of a build process. The use of M25/M24 will cause the execution of pause and resume system macros.

##### Parameters

- **Tnn** Logical trigger number to associate the endstop input(s) with, from zero up to a firmware-specific maximum (e.g. 9 for RepRapFirmware)
- **X, Y, Z, E** Selects endstop input(s) to monitor
- **P** Reserved, may be used in future to allow general I/O pins to cause triggers
- **S** Whether trigger occurs on a rising edge of that input (S1, default), falling edge (S0), or ignores that input (S-1). By default, all triggers ignore all inputs.
- **C** Condition: whether to trigger at any time (C0, default) or only when printing a file from SD card (C1)

##### Examples

\

``` cblock
M581 E1:2 S1 T2 C1 ; invoke trigger 2 when a rising edge is detected on the E1 or E2 endstop input and a file is being printed from SD card
```

##### Notes

- When M581 is executed, if the T parameter is present but the other parameters are omitted, the trigger inputs and edge polarities for that trigger number are reported. Otherwise, the specified inputs and their polarities are added to the conditions that cause that trigger. Using S-1 with no X Y Z or E parameters sets the trigger back to ignoring all inputs.
- Trigger number 0 causes an emergency stop as if M112 had been received. Trigger number 1 causes the print to be paused as if M25 had been received. Any trigger number \# greater than 1 causes the macro file sys/trigger#.g to be executed. Polling for further trigger conditions is suspended until the trigger macro file has been completed. RepRapFirmware does not wait for all queued moves to be completed before executing the macro, so you may wish to use the M400 command at the start of your macro file. If several triggers are pending, the one with the lowest trigger number takes priority.
- A maximum of 16 triggers can be configured on Duet 2.
- **Warning**: if executed during a build process and more than one line long, the GCode within the trigger file may be executed between later commands from the build file. Bounding the trigger file with M25 and M24 may help, but this will cause error warnings if the trigger happens outside of a build process. The use of M25/M24 will cause the execution of pause and resume system macros.

## M581.1: Configure external trigger on expression

*Supported in RRF 3.7 and later*

##### Parameters

- **Tnn** (required) Logical trigger number to associate the input(s) with, from zero up to a firmware-specific maximum
- **P"expression"** Specifies the object model expression to use, or use P-1 to delete the trigger
- **R** Enable condition: whether to trigger at any time (R0, default), only when printing a file from SD card (R1), or only when not printing a file from SD card (R2). R-1 temporarily disables the trigger.
- **Kn** Action when the trigger fires, see <a href="/User_manual/Reference/Gcodes/M581" class="is-internal-link is-valid-page">M581</a> (RRF 3.7.1 and later)

##### Examples

\

``` cblock
M581.1 T2 P"sensors.gpIn[0].value = 1" R1 ; invoke trigger 2 when the digital input configured using M950 J0 changes from inactive to active
M581.1 T2 P-1                       ; don't invoke trigger 2 on any input change any more
```

##### Notes

- This is similar to M581 except that the trigger occurs when the value of the expression provided by the P parameter changes from **false** to **true**. The expression must yield a boolean result.
- If an error occurs while evaluating the expression during execution of M581.1 then an error message is returned and the trigger is not created. If no error occurs while executing M581.1 but an error occurs while evaluating the expression subsequently, an error message is reported to all input channels and the trigger is disabled.
- M581 and M581.1 use the same set of trigger numbers. Regardless of whether trigger number \# was created using M581 or M581.1, you can use either `M581 T# P-1` or `M581.1 T# P-1` to delete it. Likewise you can use either `M581 T#` or `M581.1 T#` to report on it, and either `M581 T# Rn` or `M581.1 T# Rn` to change its enable condition, and either `M581 T# Kn` or `M581.1 T# Kn` to change its action.
- A trigger may be configured to respond to either input pin changes (M581) or to expression value changes (M581.1) but not both at the same time. Using M581.1 to create an expression-based trigger deletes any trigger conditions previously configured by M581 on the same trigger number, and vice versa.

## M582: Check external trigger

### Parameters

- **Tnn** Trigger number to poll
- **Sn** (optional, RRF 3.5 and later only) 0 = only trigger if the input states are at the correct level (default), 1 = trigger unconditionally

### Examples

\

``` cblock
M582 T2    ; check levels of inputs that give rise to trigger #2
M582 T3 S1 ; set trigger #3 pending unconditionally
```

### Notes

- Triggers set up by the M581 command are normally activated only when the specified inputs change state. This command provides a way of causing the trigger to be executed if the input is at a certain level. For each of the inputs associated with the trigger, the trigger condition will be checked as if the input had just changed from the opposite state to the current state. If the S1 parameter is used then the trigger will be activated unconditionally (RRF 3.5 and later only).
- For example, if you use M581 to support an out-of-filament sensor, then M582 allows you to check for out-of-filament just before starting a print.
- You can use M582 regardless of whether the trigger was created using M581 or M581.1.

## M584: Set drive mapping

RepRapFirmware 3.5 and later

RepRapFirmware 3.4.x and earlier

##### Parameters

- **Xnnn** Driver number(s) for X motor(s)
- **Ynnn** Driver number(s) for Y motor(s)
- **Znnn** Driver number(s) for Z motor(s)
- **Ennn** Driver number(s) for E motor(s)
- **Unnn, Vnnn, Wnnn, Annn, ...** Additional axes and driver number(s). Available axis names are UVWABCDabcdef, additionally ghijklmnopqrstuvwxyz on Duet 3 MB6HC and MB6XD only.
- **Rn** (optional) 0 = axes created in this command are linear, 1 = axes created are rotational. If not present, RRF assumes UVW are linear and ABCD are rotational.
- **Sn** (optional) 0 = axes created in this command are treated as linear in feedrate calculations, 1 = axes created are treated as rotational in feedrate calculations. See section 2.1.2.5 of the NIST GCode standard for how the feedrate is interpreted. Default is S0 for linear axes and S1 for rotational axes (see the R parameter).
- **Pnnn** Number of visible axes, defaults to the total number of axes configured, excluding extruder drives.

##### Notes (3.5.x and later)

- You can use M584 to create additional axes - for example, to represent additional carriages on a machine with multiple independent X carriages. You can create new axes in any order.
- The maximum number of axes configurable is dependent on the firmware version, see: <a href="/User_manual/RepRapFirmware/RepRapFirmware_overview#firmware-configuration-limits" class="is-internal-link is-valid-page">RepRapFirmware overview, firmware configuration limits</a>
- **VERY IMPORTANT!** X (driver 0), Y (driver 1) and Z (driver 2) are assigned by default.
- There are no default extruder drives; all extruder drives must be declared explicitly using M584.
- Using M584 to map drivers to axes does not affect endstop inputs. Endstop inputs for each axis need to be defined.
- In RRF 3.6 and later, if M584 assigns drivers to an axis or extruder that uses phase stepping, that axis or extruder is changed to step and direction mode. Use <a href="/User_manual/Reference/Gcodes/M970" class="is-internal-link is-valid-page" target="_blank">M970</a> after M584 to enable phase stepping again.

##### Parameters

- **Xnnn** Driver number(s) for X motor(s)
- **Ynnn** Driver number(s) for Y motor(s)
- **Znnn** Driver number(s) for Z motor(s)
- **Ennn** Driver number(s) for E motor(s)
- **Unnn, Vnnn, Wnnn, Annn, ...** Additional axes and driver number(s). Available axis names depend on firmware version:\
  UVW available from RepRapFirmware 1.16\
  UVWABC available from RepRapFirmware 1.19 and 2.x\
  UVWABCD available from RepRapFirmware 3.0 to 3.2\
  UVWABCDabcdefghijkl available in RepRapFirmware 3.4
- **Rn** (optional, supported in RRF 3.2 and later) 0 = axes created in this command are linear, 1 = axes created are rotational. If not present, RRF 3.2 and later assume UVW are linear and ABCD are rotational.
- **Sn** (optional, supported in RRF 3.2 and later) 0 = axes created in this command are treated as linear in feedrate calculations, 1 = axes created are treated as rotational in feedrate calculations. See section 2.1.2.5 of the NIST GCode standard for how the feedrate is interpreted. Default is S0 for linear axes and S1 for rotational axes (see the R parameter).
- **Pnnn** Number of visible axes, defaults to the total number of axes configured, excluding extruder drives.

##### Notes (3.4 and earlier)

- You can use M584 to create additional axes - for example, to represent additional carriages on a machine with multiple independent X carriages.
- In 1.20 and later firmware you can create new axes in any order. In earlier firmware versions, additional axes must be created in the order UVWABC.
- The maximum number of axes configurable is dependent on the firmware version, see: <a href="/User_manual/RepRapFirmware/RepRapFirmware_overview#firmware-configuration-limits" class="is-internal-link is-valid-page">RepRapFirmware overview, firmware configuration limits</a>
- **VERY IMPORTANT!** From **RRF 3.3**, X (driver 0), Y (driver 1) and Z (driver 2) are assigned by default. There are no default extruder drives; all extruder drives must be declared explicitly using M584.
- In **RRF 3.2.2 and earlier**, X (driver 0), Y (driver 1), Z (driver 2) and one extruder (driver 3) are assigned by default.
- Changing an existing drive (i.e. X, Y, Z or E) to a different driver with an **existing** assignment will result in two axes using the same driver, e.g. M584 X1 results in 'Driver assignments: X1 Y1 Z2'. Changing a drive to an unassigned driver results in the drive moving to the new driver, e.g. M584 Z3 results in 'Driver assignments: X1 Y1 Z3'. This may result in unexpected behaviour. It is best practice to define all drives explicitly as in the above example, if you are not using the default drive/driver assignments.
- Using M584 to map drivers to axes does not affect endstop inputs.
  - In RRF 3, endstop inputs for each axis need to be defined.
  - In RRF 2, endstop inputs XYZ are pre-allocated. After that, they are allocated in the order in which axes are created. So if you create just one extra axis (e.g. U), it will use the E0 endstop input. If more than one axis is created in a single M584 command, endstop inputs are allocated to the new axes in axis creation order (see previous item). For example, M584 C5 U6 would allocate endstop input E0 to the U axis and E1 to the C axis.

### Order dependency

- M584 must come earlier in config.g than any M350 and M906 commands. If it creates new axes, it must also be earlier than any M92, M201, M203, M208, M350, M566, M574, M667 and M669 commands.

### Examples

\

``` cblock
M584 X0 Y1 Z2:3 E4:5:6 ; Driver 0 controls the X motor, 1 controls Y, 2 and 3 control Z motors, 4, 5 and 6 control E motors
```

### Notes (all versions)

- Every driver that is assigned must have its current set using M906. Not setting a current will default to a low current (approx 1/32 of the driver max current). M906 will report 0 until a current is assigned. Disable the driver explicitly if you do not want any current sent to a driver that is assigned.

- Because GCode is normally case-insensitive, axes that are represented by lowercase letters must be prefixed with a single quote character in GCode commands. For example, M584 'A1.2 would assign axis 'a' to driver 1.2, and G1 'A10 would move the 'a' axis to the 10mm or 10 degree position (or by 10mm or 10 degrees if in relative mode).

- **P** parameter: You can hide axes, starting with the last axis created, using the P parameter. Hidden axes have no homing buttons or jog controls in the user interface.

- If you create more than one axis in an M584 command, the axes are created in the order UVWABCDabcdefghijkl regardless of the order of the parameters in the M584 command. This affects which axes will be hidden if you use the M584 P parameter to hide axes. For example, M584 C5 U6 creates axes U and C in that order, so M584 P4 would hide the C axis, not the U axis. If you want to create the axes in the order C then U (so that M584 P4 hides the U axis), use two M584 commands: M584 C5 followed by M584 U6.

- RepRapFirmware does not support individual motor settings where an axis has multiple motors connected to different stepper drivers. The first parameter specified will be used for all motors on the axis. You should use identical motors on any axis that has more than one motor to avoid unexpected behaviour. Example: If you have two motors on your Z axis, physically connected to Z and E0 stepper drivers, configured with M584 Z2:3, set M92 Z80, not M92 Z80:80

- On the Duet 2 WiFi and Duet 2 Ethernet, if you configure multiple drivers for an axis, either all of them must be TMC2660 drivers on the Duet or a Duet expansion board, or none of them must be. This is to facilitate dynamic microstepping and other features of the TMC2660.

- On Duet 3 mainboards and expansion boards, the drivers are assigned with \<board CAN address\>.\<driver number\>. The mainboard is always CAN address 0, and is implied if omitted. Example:

  \

  ``` cblock
  M584 X0 Y1 Z2 E3:4:1.0:1.1
  ```

  The "0" index for the main board is implicit. This is equivalent to the previous example:\

  ``` cblock
  M584 X0.0 Y0.1 Z0.2 E0.3:0.4:1.0:1.1
  ```

- If you assign an axis or extruder to one or more drivers, and later you want to reassign it to a different driver, then to ensure correct operation you must disable those axes/extruders using M18 before using M584 to reassign them. After using M584, you must set the motor current using M906 and the microstepping using M350. Example:

  \

  ``` cblock
  ; Here axis B and extruder E0 have already been assigned and possibly moved, but we now want to reassign them
  M18 B E0      ; disable the axes/extruder that we are going to reassign
  M584 B3 E4     ; reassign them
  M906 B1000 E1000  ; set the motor currents
  M350 B16 E16 I1  ; set the microstepping
  ```

## M585: Probe Tool

*Supported in RRF 1.20 and later.*

In machines with at least one tool probe, this GCode updates the current tool's offset by driving it into a given endstop. This works similarly to G1 .. H1 (machine homing; G1 .. S1 is RRF 2.02 and earlier) except that it sets the offset of the current tool instead of the machine position, and that a custom endstop number (RRF 2.x) or custom Z probe (RRF 3.x) can be used.

RepRapFirmware 3.x

RepRapFirmware 2.x and earlier

##### Parameters

- **Xnnn** - Probe tool in X direction where nnn specifies the expected distance between the trigger point of your endstop switch and the starting point
- **Ynnn** - Probe tool in Y direction where nnn specifies the expected distance between the trigger point of your endstop switch and the starting point
- **Znnn** - Probe tool in Z direction where nnn specifies the expected distance between the trigger point of your endstop switch and the starting point
- **U,V,W,A,B,Cnnn** - As for X,Y,Z above
- **Pn** - Z probe number to use (optional)
- **Kn** - Z probe number to use (optional). K is an alternative to P. If both are present, K is used.
- **Fnnn** - Requested feedrate of the probing move. This parameter is required.
- **Snnn** - Direction of the probing move. S=0 (default) means travel forwards (towards the axis maximum), S=1 means go backwards (towards the axis minimum)
- **Rnnn** - Probing radius, i.e. the relative movement amount from the current position (optional, if used the S parameter is ignored)

##### Examples

\

``` cblock
M558 K1 P8 C"!io3.in" ; create probe #1 for use with M585, active low
...
M585 X100 F600 P1 S0 ; probe X until probe #1 is triggered
```

##### Notes

- Only one axis can be specified per M585 call, and XYZ are not the only possible axes for this code (UVWABC would be valid as well).
- The values of the XYZ parameters are the absolute distances between the position at which the endstop is actually triggered and your own start position. It is mandatory to measure this distance once before M585 can be used reliably. An example: Say you wish to probe the tool offset on the X axis. If the trigger position of your endstop is at X=210 and you want to drive your tool from X=190 into the endstop switch, you need to specify -20 as your X parameter because you expect to travel 20mm towards the endstop switch and need to correct this factor. If you drive the tool backwards (e.g. from X=210 to X=190), the correction factor should be 20.
- You can use M585 to probe until a regular axis endstop is triggered.
- If you want to probe until a custom input is triggered, use M558 to configure an additional probe that uses that pin, then refer to that probe in your M585 command. See example above.
- In principle the following workflow should be performed for each axis using a macro file. You may wish to enhance this workflow depending on your own requirements and endstop configuration.
  - Reset the axis tool offset (G10 Pxx X0 Y0 Z0)
  - Select your tool (Txx)
  - Move the tool to your starting position (G1 X?? Y?? Z?? F3000)
  - Drive the tool into the endstop or custom input, stop there and apply the new tool offset with the given correction factor (M585 XYZ?? F1000 P??)
  - Call G10 Pxx with your tool number to get the corrected tool offset or call M500 (supported in RRF 1.20 and later) to store the probed tool offsets on the SD card

##### Parameters

- **Xnnn** - Probe tool in X direction where nnn specifies the expected distance between the trigger point of your endstop switch and the starting point
- **Ynnn** - Probe tool in Y direction where nnn specifies the expected distance between the trigger point of your endstop switch and the starting point
- **Znnn** - Probe tool in Z direction where nnn specifies the expected distance between the trigger point of your endstop switch and the starting point
- **U,V,W,A,B,Cnnn** - As for X,Y,Z above
- **Ennn** - Custom endstop number to use (optional). This must be the drive number of the corresponding endstop (i.e. X=0, Y=1, Z=2, E0=3 etc.)
- **Lnnn** - Trigger level of the custom endstop (optional, 0 = active-low, 1 = active-high). This requires the 'E' parameter to be present \[RRF 2.04 and later\]
- **Fnnn** - Requested feedrate of the probing move. If this parameter is omitted, the last set feedrate is used
- **Snnn** - Direction of the probing move. S=0 (default) means travel forwards (towards the axis maximum), S=1 means go backwards (towards the axis minimum)
- **Rnnn** - Probing radius, i.e. the relative movement amount from the current position (optional, if used the S parameter is ignored) \[requires RRF 1.20 or later\]

##### Examples

\

``` cblock
M585 X100 F600 E3 L0 S0 ; probe X until E0 endstop goes low
```

##### Notes

- Only one axis can be specified per M585 call, and XYZ are not the only possible axes for this code (UVWABC would be valid as well).

- The values of the XYZ parameters are the absolute distances between the position at which the endstop is actually triggered and your own start position. It is mandatory to measure this distance once before M585 can be used reliably. An example: Say you wish to probe the tool offset on the X axis. If the trigger position of your endstop is at X=210 and you want to drive your tool from X=190 into the endstop switch, you need to specify -20 as your X parameter because you expect to travel 20mm towards the endstop switch and need to correct this factor. If you drive the tool backwards (e.g. from X=210 to X=190), the correction factor should be 20.

- In case you are using different switches for tool probing, RepRapFirmware allows you to use a custom endstop. If a different endstop than the axis endstop is used, the drive number of the matching endstop can be specified via the optional E parameter (e.g. E4 for the E1 endstop).

- In principle the following workflow should be performed for each axis using a macro file. You may wish to enhance this workflow depending on your own requirements and endstop configuration.

  - Reset the axis tool offset (G10/M568 Pxx X0 Y0 Z0)
  - Select your tool (Txx)
  - Move the tool to your starting position (G1 X?? Y?? Z?? F3000)
  - Drive the tool into the endstop, stop there and apply the new tool offset with the given correction factor (M585 XYZ?? F1000 E??)
  - Call G10 Pxx with your tool number to get the corrected tool offset or call M500 (supported in RRF 1.20 and later) to store the probed tool offsets on the SD card

## M586: Configure network protocols

### Parameters

- **Inn** Interface number (RRF 3 and later, defaults to 0, only supported in standalone mode)
- **Pnn** Protocol: 0 = HTTP or HTTPS, 1 = FTP or SFTP, 2 = Telnet or SSH (which of the two choices depends on the T parameter), 3 = multicast discovery (OEM-specific), 4 = MQTT (see M586.4 below)
- **Snn** 0 = disable this protocol, 1 = enable this protocol
- **Hnn** Remote server IP address (only applicable for MQTT, see also M586.4)
- **Rnn** TCP port number to use for the specified protocol. Ignored unless S = 1. If this parameter is not provided then the default port for that protocol and TLS setting is used. When T=0 the default port numbers are 80, 21 and 23 respectively.
- **Tn** 0 = plain protocol (default), 1 = TLS variant. Ignored unless S = 1. In standalone mode (RRF 3.7 and later, requires `M552 T1`) the TLS variants are HTTPS, FTPS and TelnetS on default ports 443, 990 and 992, and they are enabled independently of the plain protocols, so `M586 P0 S1 T1` adds HTTPS and leaves HTTP running. In SBC mode the TLS variants are HTTPS, SFTP and SSH.
- **C"\<site\>"** (RRF 3.2 and later only) Set or reset allowed site for Cross-Origin Resource Sharing (CORS) HTTP requests

### Examples

\

``` cblock
; standalone mode
M586 P0 S1 ; enable HTTP
M586 P1 S0 ; disable FTP
M586 P2 S1 ; enable Telnet
; SBC mode
; NOTE: In SBC mode sending these makes a persistent change, so do not add to config.g
M586 P0 T1 S1 ; enable HTTPS
M586 P1 T1 S1 ; enable SFTP
M586 P2 T1 S1 ; enable SSH
```

### Notes

- In standalone mode, secure protocols need RRF 3.7 or later, a board with an Ethernet interface or an ESP32-based WiFi module, and TLS support enabled with `M552 T1`. `M586 Pn S0` disables both the plain and the TLS variant of the protocol.
- In SBC mode, sending this command makes a persistent change. It does not need to be added to dsf-config.g. It should NOT be included in config.g.
- In SBC mode, `M586 I` is not supported. Configure ufw or another firewall to restrict protocol access per adapter if required.
- M586 with no S parameter reports the current support for the available protocols.
- RepRapFirmware 1.18 to 3.6 enable only HTTP (or HTTPS if supported) protocol by default. If you wish to enable FTP and/or Telnet, enable them using this command once or twice in config.g.
- In RRF 3.7 and later in standalone mode, no protocol is enabled by default. Use `M586 P0 S1` in config.g to enable HTTP, which Duet Web Control needs. On a Duet 3 MB6HC with the optional WiFi module, use `M586 I1 P0 S1` to enable HTTP on the WiFi interface.
- To connect via FTP, use an FTP client such as FileZilla. In FileZilla, create a 'New site', give it a name, then set the 'Host' to the Duet's IP address or .local hostname. Set 'Logon Type' to 'Anonymous', and in 'Transfer Settings' check 'Limit number of simultaneous connections' and set 'Maximum number of connections' to 1. Then connect.

## M586.4: Configure MQTT Client

*Supported from firmware version 3.5, on WiFi-equipped Duet 3 series main boards running in standalone mode. Requires the WiFi interface to be running WiFi server version 2.1 or later. Supported in SBC mode and Duet 3 series with Ethernet networks from 3.6.0*

### Parameters

- **U"username"** Username for authenticating with MQTT broker that does not allow anonymous login (not needed if broker supports anonymous login)
- **K"password"** Password for authenticating with MQTT broker that does not allow anonymous login (only processed if the `U` parameter is also present; not needed if broker supports anonymous login).
- **C"client-id"** Set fixed MQTT client ID, used with persistent sessions (see notes).
- **W"will-message"** Set message to send to subscribers when MQTT client does not disconnect from the broker gracefully (such as sudden shutdown of the board, network loss, etc.). If not set, no message is sent to subscribers.
- **T"will-topic"** The topic to publish the will message under (only processed if the `W` parameter is also present).
- **Qn** QOS level of the will message, from `0` to `2` (only processed if the `W` parameter is also present, optional). Defaults to `0` if not specified.
- **Rn** Set retain flag of the will message, `1` or `0` (only processed if the `W` parameter is also present, optional). Defaults to `0` if not specified.
- **S"subscribe-topic"** Add topic to subscribe to.
- **On** Max QOS level of the subscription, from `0` to `2` (only processed if the `S` parameter is also present).
- **Nn** (RRF 3.6 and later, standalone mode only) Clean session flag, `1` or `0`. Use `N0` to request a persistent session. Defaults to `1` if not specified.

### Example

#### In standalone/SBC mode (RRF 3.6 and later):

\

``` cblock
M586.4 C"duet"                      ; Set client ID
M586.4 U"username" K"password"      ; Set authentication credentials
M586.4 S"subscription" O2           ; Subscribe to topic
M586 P4 R1884 H192.168.10.244 S1    ; Enable MQTT protocol/client
M118 P6 S"message" T"topic"         ; Publish message (See M118 for more details)
M586 P4 S0                          ; Disable MQTT protocol/client; disconnects from broker gracefully.
```

#### In SBC mode:

\

``` cblock
M586.4 C"duet" U"username" K"password" S"subscription" O2 ; configure MQTT parameters
M586 P4 R1884 H192.168.10.244 S1    ; Enable MQTT protocol/client
M118 P6 S"message" T"topic"         ; Publish message (See M118 for more details)
M586 P4 S0                          ; Disable MQTT protocol/client; disconnects from broker 
```

### Notes

- In standalone mode:
  - In RRF 3.5 the C parameter is not supported. It is supported in RRF 3.6.
  - Parameters can be set in a single line, or in multiple lines.
- In SBC mode:
  - In RRF 3.6 parameters C, U, K are optional. Parameters do not need to be set in a single line.
  - In RRF 3.5 parameters C, U, K are always required. All the parameters should be set in a single line (see SBC example above).
- For a full demonstration, see <a href="https://github.com/Duet3D/MQTT-WPA2-Enterprise-Demo" class="is-external-link" target="_blank" rel="noreferrer">this GitHub repository</a>.

## M587: Add WiFi host network to remembered list, or list remembered networks

**This command must not be used in the config.g file.**

### Parameters

- **S"ccc"** Network SSID (case sensitive)
- **P"ccc"** Network password (case sensitive)
- **Inn.nn.nn.nn** (optional) IP address to use when connected to this network. If zero or not specified then an IP address will be acquired via DHCP.
- **Jnn.nn.nn.nn** (optional) Gateway IP address to use when connected to this network. Only used when a fixed IP address is set with the I parameter. When the IP address is acquired via DHCP, the gateway is also acquired via DHCP.
- **Knn.nn.nn.nn** (optional) Netmask to use when connected to this network. Only used when a fixed IP address is set with the I parameter. When the IP address is acquired via DHCP, the netmask is also acquired via DHCP.
- **Lnn.nn.nn.nn** (optional, supported only by DuetPi + DSF v3.3 or newer) DNS server to use
- **Cnnn** (supported only by DuetPi + DSF v3.3 or newer) Country code for the WiFi adapter, only required if not set before
- **Fn** (optional) Format of the response when M587 is used to report the remembered list: 0=plain text (default), 1=JSON
- **Xn** (optional, RRF 3.5 and later only, standalone mode only) Authentication mode, default 0 (WPA2-PSK)

The SSID and password must always be enclosed in double quotation marks.

RepRapFirmware 3.5 and later with WiFiServer 2.1 and later support WiFi Enterprise Authentication experimentally. The modes supported are:

- EAP-TLS (ESP32-S3 WiFi modules only) - certificate-based authentication; needs a client certificate, private key and an optional private key password
- EAP-TTLS-MSCHAPv2 - username and password authentication
- EAP-PEAP-MSCHAPv2 - username and password authentication

All three protocols accept an anonymous identity and a CA validation certificate. EAP-TLS requires the anonymous identity; for the other two it is optional.

When using one of these modes there are additional parameters and the meaning of the P parameter may be changed, as follows:

- **Xn** Authentication mode: 0=WPA2-PSK, 1=EAP-TLS (supported on ESP32-S3 WiFi modules only), 2=EAP-PEAP-MSCHAPv2, 3=EAP-TTLS-MSCHAPv2
- **E"eee"** Filename of CA validation certificate in /sys directory of SD card
- **A"aaa"** Anonymous identity (required for EAP-TLS)

### Protocol-specific parameters:

**EAP-TLS**

- **U"uuu"** Filename of client/user certificate in /sys directory
- **P"ppp"** Filename of private key file in /sys directory
- **Q"qqq"** Private key password

**EAP-TTLS-MSCHAPv2 and EAP-PEAP-MSCHAPv2**

- **U"uuu"** Username
- **P"ppp"** Password

### Examples

\

``` cblock
M587 S"Network-ssid-123" P"Password123" I192.168.1.200  ; connect to access point "Network-ssid-123" using WPA2-PSK authentication
M587 X2 E"ca.pem" S"test-ap" U"bob" P"hello"  ; Connect to AP "test-ap" with EAP-PEAP-MSCHAPv2, username "bob" and password "hello". Perform CA validation with certificate sys/ca.pem
```

### Notes

- In standalone mode, the IP address, gateway and netmask of a WiFi interface are set only by M587. M553 and M554 apply to Ethernet interfaces only, and their I parameter does not select a WiFi interface.
- In SBC mode (v3.3 and later) it is not possible to configure different IP addresses per SSID.
- In SBC mode, sending this command makes a persistent change. It does not need to be added to dsf-config.g. It should NOT be included in config.g.
- Many programs used to send GCodes convert all characters to uppercase. In firmware 1.19.2 and later, within any quoted string you can use a single-quote character to indicate that the following character should be changed to lowercase. For example, M587 S"ABC" P"P'A'S'SW'O'R'D" would specify that the password is "PassWord". Use two single quote characters to represent one actual single quote character in the password or in the SSID. For example, if your SSID is "Pete's network" then enter "Pete''s network".
- The use of special characters in the SSID cannot be guaranteed to work. In general it's best to avoid most special characters. Spaces, periods, dashes, underscores, and other punctuation are likely OK, but special characters on the number keys (@#\$%^&\*) are likely not safe. If you are having trouble adding your SSID, try a simplified version with only letters and numbers.
- M587 with no parameters lists all the remembered SSIDs, but not the remembered passwords.
- The M587 command will fail if the WiFi module has not yet been taken out of reset. So if the WiFi module has not been started, send M552 S0 to put it in idle mode first.
- When connecting to an open network with no password, M587 still requires the P parameter. However, it doesn't matter what password you provide as long as it is empty (P"", standalone mode only) or meets the minimum length requirement (8 characters) for M587.

**Important!** Do not use M587 within config.g. As well as being a security hazard, writing the access point parameters to the WiFi chip every time you start the Duet may eventually wear out the flash memory. Also, the WiFi module does not get enabled until the end of running config.g (see <a href="https://forum.duet3d.com/post/42798" class="is-external-link" target="_blank" rel="noreferrer">this forum thread</a> for an explanation). It is better to use a macro to send M587.

## M587.1: Start network scan

**This command must not be used in the config.g file.**

Supported only by RRF 3.5 or later with WiFi firmware 2.0 or later.

### Parameters

None

This command causes the WiFi module to start a network scan. During the scan, any existing WiFi connection will be lost until the scan is complete. If starting this command from Duet Web Control connected over WiFi, wait for the reconnection before sending M587.2.

## M587.2: Return network scan results

**This command must not be used in the config.g file.**

Supported only by RRF 3.5 or later with WiFi firmware 2.0 or later.

### Parameters

- **Fn** 0 = report in plain text (default), 1 = report in JSON format

This command waits for any active WiFi scan to complete, then returns the result. The JSON format is intended for use by Duet Web Control, PanelDue and other user interfaces.

## M588: Forget WiFi host network

**This command must not be used in the config.g file.**

### Parameters

- **S"ccc"** Network SSID to remove from the remembered list

### Examples

\

``` cblock
M588 S"Network-ssid-123"
M588 S"*"
```

### Notes

- The specified SSID will be removed from the remembered list and the associated password cleared out of EEPROM. If the SSID is given as "\*" then all remembered networks will be forgotten. In standalone mode, M588 S"\*" also resets the WiFi module to its factory settings.
- Removing the SSID of the access point that the Duet is connected to will not disconnect it from the access point (but future attempts to connect to it will fail unless it is added back).
- The M588 command will fail if the WiFi module has not yet been taken out of reset. So if the WiFi module has not been started, send M552 S0 to put it in idle mode first. M588 does not work from within config.g at startup.
- In SBC mode, sending this command makes a persistent change. It does not need to be added to dsf-config.g. It should NOT be included in config.g.

## M589: Configure access point parameters

**This command must not be used in the config.g file.**

### Parameters

- **S"ccc"** The SSID that the WiFi interface should use when it is commanded to run as an access point. In standalone mode, S"\*" deletes the access point details from the WiFi module.
- **P"ccc"** The WiFi password (must be at least 8 characters long)
- **Inn.nn.nn.nn** The IP address to use
- **Cnn** The WiFi channel to use (optional)
- **Tnn** (standalone mode only) Maximum transmit power of the WiFi module, from 0 to 20.5dBm. T is ignored if the S parameter is present, so use it in a separate M589 command.

### Examples

\

``` cblock
M589 S"DuetSSID" P"password" I192.168.0.1 C1
```

### Usage

**To use AP mode:**

- Send an M589 command once from the console, or via a macro, to set the access point name, IP address etc. These parameters will be saved within the WiFi module.
- The password must be at least 8 characters long. See the notes for <a href="/User_manual/Reference/Gcodes/M587" class="is-internal-link is-valid-page">M587</a> for valid characters.
- The M589 command will fail if the WiFi module has not yet been taken out of reset. So if the WiFi module has not been started, send M552 S0 to put it in idle mode first.
- M589 does not work from within config.g at startup.
- Use M552 S2 in config.g to start the WiFi module.
- WPA2 security will be used by default.
- Look for the wireless network name you specified on your device and connect to it using the password you set.

### Notes

- In SBC mode, sending this command makes a persistent change. It does not need to be added to dsf-config.g. It should NOT be included in config.g.

## M591: Configure filament sensing

This command configures a given pin to read a filament sensor and configures filament monitoring for its corresponding extruder. The filament sensor may be a simple switch that detects the presence of filament, or a sensor that measures filament motion (e.g. laser, magnetic or pulsed filament monitor), or both.

In RRF 3.7.0 and later, filament monitors that can detect filament presence report it in the object model as sensors.filamentMonitors\[\].filamentPresent, and the presence and motion indications of a monitor are available as virtual general purpose input ports (see M950) for use with triggers and for terminating filament loading moves (see the E parameter of M574).

In **RRF 3.4 and later** the action on a filament error is to raise a filament-error event. See <a href="/User_manual/RepRapFirmware/Events" class="is-internal-link is-valid-page" target="_blank">Events</a>.

In **RRF 3.3 and 3.2** the action on a filament error is to:

- pause the print
- run filament-error#.g if available, where \# is the extruder number
- failing that, run filament-error.g if available
- failing that, show a message on all available targets with the type of filament error and invoke system macro pause.g. The job is paused and will need manual intervention to resume the print.

**RRF 1.19 to 3.1.1** does not support filament-error macros. The action on a filament error is to enter the Pausing state, show a message on all available targets with the type of filament error, and invoke system macro pause.g. The job is paused and will need manual intervention to resume the print.\
Note that filament monitoring in RRF is only active when printing from SD card, unless it is enabled with S2 (RRF 3.5.0 and later).

M591 - RepRapFirmware 3.x

M591 - RepRapFirmware 1.21 to 2.x

M591 - RepRapFirmware 1.20 and earlier

##### Parameters

- **Dnn** Extruder number (0, 1, 2...)
- **Pnn** Type of sensor:
  - 0 = none
  - 1 = simple sensor (high signal when filament present)
  - 2 = simple sensor (low signal when filament present)
  - 3 = Duet3D rotating magnet sensor
  - 4 = Duet3D rotating magnet sensor with microswitch
  - 5 = Duet3D laser sensor
  - 6 = Duet3D laser sensor with microswitch
  - 7 = pulse-generating sensor
- **C"name"** Pin name the filament sensor is connected to (RRF3 only), see <a href="/User_manual/RepRapFirmware/Migration_RRF2_to_RRF3#pin-names" class="is-internal-link is-valid-page" target="_blank">Pin Names</a>. DueX2/5 users, see Notes below.
- **Sn** 0 = disable filament monitoring (default), 1 = enable filament monitoring when printing from SD card, 2 = enable filament monitoring all the time (S2 is supported in RRF 3.5.0 and later). Filament monitors accumulate calibration data (where applicable) even when filament monitoring is disabled.

**Additional parameters for Duet3D rotating magnet filament monitor**

- **Raa:bb** Allow the filament movement reported by the sensor to be between aa% and bb% of the commanded values; if it is outside these values and filament monitoring is enabled, the print will be paused. The default is R60:160
- **Enn** minimum extrusion length before a commanded/measured comparison is done, default 3mm
- **An** 1 = check All extruder motion, 0 (default) = only check extruder motion of printing moves (moves with both movement and forward extrusion)
- **Lnn** Filament movement per complete rotation of the sense wheel, in mm, default 25.1

**Additional parameters for Duet3D laser filament monitor**

- **Lnn** (firmware 3.2 and later) Calibration factor, default 1.0. The filament movement reported by the laser sensor is multiplied by this value before being compared with the commanded extrusion. Intended for use with sensors that use the laser to read movement of a wheel that is turned by the filament.
- **R, E, A** As for Duet3D magnetic filament monitor

**Additional parameters for a pulse-generating filament monitor**

- **Lnn** Filament movement per pulse in mm, default 1.0
- **R, E** As for Duet3D laser filament monitor, except that the default for E is 5mm

##### Examples

\

``` cblock
M591 P3 C"io3.in" S1 D0 ; filament monitor connected to io3.in pin
M591 D0 ; display filament sensor parameters for extruder 0
```

##### Parameters

As RRF3, except the 'C' parameter is the endstop number.

- **Cnn** Which input the filament sensor is connected to. On Duet electronics: 0=X endstop input, 1=Y endstop input, 2=Z endstop input, 3=E0 endstop input etc. DueX2/5 users, see Notes below.

##### Examples

\

``` cblock
M591 D0 P3 C3 S1 R70:130 L24.8 E3.0 ; Duet3D rotating magnet sensor for extruder drive 0 is connected to E0 endstop input, enabled, sensitivity 24.8mm/rev, 70% to 130% tolerance, 3mm detection length
M591 D0 ; display filament sensor parameters for extruder drive 0
```

##### Parameters

- **Dnn** Extruder drive number (0, 1, 2...)
- **Pnn** Type of sensor, where:
  - 0 = none
  - 1 = simple sensor (high signal when filament present)
  - 2 = simple sensor (low signal when filament present)
  - 3 = Duet3D rotating magnet sensor
  - 4 = Duet3D rotating magnet sensor with microswitch
- **Cn** Which input the filament sensor is connected to. On Duet electronics: 0 = X endstop input, 1 = Y endstop input, 2 = Z endstop input, 3 = E0 endstop input etc. DueX2/5 users, see Notes below.

**Additional parameters for Duet3D rotating magnet filament monitor**

- **Snn** Sensitivity, in mm of filament movement per complete rotation of the sense wheel.
- **Rnn** Tolerance as a percentage of the commanded extrusion amount. A negative value puts the firmware in calibration mode.
- **Enn** minimum extrusion length before a commanded/measured comparison is done, default 3mm

##### Examples

\

``` cblock
M591 D0 P5 C3 R70:140 E3.0 S1 ; Duet3D rotating magnet sensor for extruder drive 0 is connected to E0 endstop input, sensitivity 1.05, tolerance 70% to 140%, 3mm detection length
M591 D1 ; display filament sensor parameters for extruder drive 1
```

### Notes

- DueX2/5: Endstop inputs on the DueX expansion board (duex.e\[2-6\]stop in RRF 3.x, C5 to C9 in RRF 2.x) can only be used for simple filament presence sensors (e.g. microswitch), not for sensors that detect motion (e.g. rotation or laser sensor). However, the endstop inputs on the Duet 2 WiFi/Ethernet CONN_LCD connector (connlcd.4 and connlcd.3 in RRF3.x, C10 and C11 in RRF 2.x) support any filament sensor.
- To free a filament sensor's GPIO pin, run M591 D# P0, where \# is the corresponding extruder.
- On Duet 3 with CAN-connected boards, a filament monitor of type 3 to 7 must be connected to the same board as the extruder driver. A simple sensor (type 1 or 2) must be connected to the same board as the extruder driver, or (in RRF 3.5.2 and later) to the main board.

### Documentation

- <a href="/Duet3D_hardware/Accessories/Rotating_Magnet_Filament_Monitor" class="is-internal-link is-valid-page" target="_blank">Duet3D Rotating Magnet Filament Monitor</a>
- <a href="/Duet3D_hardware/Accessories/Laser_Filament_Monitor" class="is-internal-link is-valid-page" target="_blank">Duet3D Laser Filament Monitor</a>
- <a href="/User_manual/Connecting_hardware/Sensors_filament" class="is-internal-link is-valid-page" target="_blank">Connecting and configuring filament-out sensors</a>

## M592: Configure nonlinear extrusion

### Parameters

- **Dnn** Extruder number (0, 1, 2...)
- **A**nnn A coefficient in the extrusion formula, default zero
- **B**nnn B coefficient in the extrusion formula, default zero
- **L**nnn Upper limit of the nonlinear extrusion compensation, default 0.2
- **T** nnn Reserved for future use, for the temperature at which these values are valid

### Examples

\

``` cblock
M592 D0 A0.01 B0.0005 ; set parameters for extruder 0

M592 D0 ; report parameters for extruder 0
```

### Description

Most extruder drives use toothed shafts to grip the filament and drive it through the hot end. As the extrusion speed increases, so does the back pressure from the hot end, and the increased back pressure causes the amount of filament extruded per step taken by the extruder stepper motor to reduce. This may be because at high back pressures, each tooth compresses and skates over the surface of the filament for longer before it manages to bite. See <a href="http://forums.reprap.org/read.php?262,802277" class="is-external-link" target="_blank" rel="noreferrer">RepRap forum post here</a> and the <a href="http://forums.reprap.org/file.php?262,file=100851,filename=graph.JPG" class="is-external-link" target="_blank" rel="noreferrer">graph here</a> for an example.

### Notes

- Nonlinear extrusion is an experimental feature in RepRapFirmware to compensate for this effect. The amount of extrusion requested is multiplied by (1 + min(L, A*v + B*v^2)) where v is the requested extrusion speed (calculated from the actual speed at which the move will take place) in mm/sec.
- Nonlinear extrusion is not applied to extruder-only movements such as retractions and filament loading.

## M593: Configure Input Shaping

The purpose of input shaping is to reduce ringing (also called ghosting).

RepRapFirmware 3.6 and later

RepRapFirmware 3.3 to 3.5

RepRapFirmware 3.2 and earlier

##### Parameters

- **P"type"** Type of input shaping to use, not case sensitive.\
  RRF 3.6 and later support "none", "zvd", "zvdd", "zvddd", "mzv", "ei2", "ei3" and "custom".
- **Fnnn** Centre frequency of ringing to cancel in Hz, 4 to 400
- **Snnn** (optional) Damping factor of ringing to be cancelled, default 0.05. In RRF 3.7.0 and later the maximum is 0.9, or 0.3 when using EI2 and 0.2 when using EI3 (0.99 in RRF 3.6).
- **Lnnn** (optional) This parameter is ignored (RRF 3.6.0 and later).
- **Hnn:nn...** Only used with P"custom" parameter. These are the individual amplitudes of each impulse except the last, and the amplitude of the last impulse will be set by RRF to 1.0 minus the sum of the other amplitudes; therefore the amplitudes provided must sum to less than 1.0 (RRF 3.6.0 and later). This parameter is required with P"custom" and takes 1 to 4 values.
- **Tnn:nn...** Only used with P"custom" parameter. These are the cumulative delays of each impulse except the first (the first has zero delay) in seconds, and must be positive and strictly increasing (RRF 3.6.0 and later). RRF 3.7.0 and later reject the command if they are not. The number of T values must be the same as the number of H values. If T is not given, the delays are multiples of half the damped period of the ringing set by F and S.

##### Examples

\

``` cblock
M593 P"zvd" F40.5 ; use ZVD input shaping to cancel ringing at 40.5Hz
M593 P"none"      ; disable input shaping
```

##### Notes

- In RRF 3.6.0, the input shaping algorithm has been changed. The new algorithm has the advantage that it can be (and is) applied to any type of move, including short segmented moves. The disadvantage is that it introduces artefacts at direction changes.
- In RRF 3.6.0, the minimum input shaping frequency has been reduced to 4Hz for all boards.
- The L parameter is not used in RRF 3.6.0 and later. The H and T parameters changed compared to earlier versions.
- In RRF 3.7.0 and later, an M593 command with F and/or S but no P parameter does not change the type of input shaping. In RRF 3.6, such a command selected ZVD input shaping if input shaping was disabled. To enable ZVD input shaping, use P"zvd".

##### Information about the Input Shapers

| Input Shaper | Shaper Duration | Band over which vibration reduced by at least 90% |
|:---|:---|----|
| ZV | 0.5 / Frequency | ± 6% Frequency |
| ZVD | 1 / Frequency | ± 20% Frequency |
| ZVDD | 1.5 / Frequency | ± 30% Frequency |
| ZVDDD | 2 / Frequency | ± 38% Frequency |
| MZV | 0.75 / Frequency | ± 10% Frequency (also at least 80% reduction from -18% to +108%) |
| EI2 | 1.5 / Frequency | ± 39% Frequency |
| EI3 | 2 / Frequency | ± 50% Frequency |

RepRapFirmware no longer supports ZV input shaping because of its poor performance.

##### Parameters

- **P"type"** Type of input shaping to use, not case sensitive.\
  RRF 3.4 supports "none", "zvd", "zvdd", "zvddd", "mzv", "ei2", "ei3" and "custom".\
  RRF 3.3 supports "none" or "daa", and if no P parameter is given but the F parameter is given then "daa" is assumed, for compatibility with previous releases.
- **Fnnn** Centre frequency of ringing to cancel in Hz
- **Snnn** (optional) Damping factor of ringing to be cancelled, default 0.1.
- **Lnnn** (optional)\
  RRF 3.5.x: Minimum fraction of the original acceleration or feedrate to which the acceleration or feedrate may be reduced in order to apply input shaping. The default is 0.25 and the acceptable range is 0.01 to 1.0.\
  RRF 3.4.x and earlier: Minimum acceleration allowed, default 10mm/sec^2. Input shaping will not be applied if it requires the average acceleration to be reduced below this value.
- **Hnn:nn...** Only used with P"custom" parameter. These are the cumulative amplitudes of each impulse except the last, so each is larger than the previous one, and the amplitude of the last will be set by RRF to 1.0.
- **Tnn:nn** Only used with P"custom" parameter. These are the durations of each impulse except the last.

##### Examples

**RRF 3.4 and later**\
\

``` cblock
M593 P"zvd" F40.5 ; use ZVD input shaping to cancel ringing at 40.5Hz
M593 P"none"      ; disable input shaping
M593 P"custom" H0.4:0.7 T0.0135:0.0135 ; use custom input shaping
```

**RRF 3.3**\
\

``` cblock
M593 P"daa" F40.5 ; use DAA to cancel ringing at 40.5Hz
M593 P"none"      ; disable DAA
```

##### Notes

- The L parameter changed in RRF 3.5.0 compared to previous versions; it is the minimum fraction of the original acceleration or feedrate to which the acceleration or feedrate may be reduced in order to apply input shaping. For example, if the commanded feedrate is F1000, L0.25 would allow the feedrate to reduce to F250, while L0.75 would only allow it to reduce to F750. So the ***least*** amount of reduction of acceleration or feedrate is from the ***highest*** L value.

##### Information about the Input Shapers

| Input Shaper | Shaper Duration | Band over which vibration reduced by at least 90% |
|:---|:---|----|
| ZV | 0.5 / Frequency | ± 6% Frequency |
| ZVD | 1 / Frequency | ± 20% Frequency |
| ZVDD | 1.5 / Frequency | ± 30% Frequency |
| ZVDDD | 2 / Frequency | ± 38% Frequency |
| MZV | 0.75 / Frequency | ± 10% Frequency (also at least 80% reduction from -18% to +108%) |
| EI2 | 1.5 / Frequency | ± 39% Frequency |
| EI3 | 2 / Frequency | ± 50% Frequency |

RepRapFirmware no longer supports ZV input shaping because of its poor performance.

##### Parameters

- **Fnnn** Centre frequency of ringing to cancel by DAA, in Hz. Zero or negative values disable DAA.
- **Lnnn** Minimum acceleration allowed, default 10mm/sec^2. DAA will not be applied if it requires the average acceleration to be reduced below this value.

**Example (RRF 3.2 and earlier)**\
\

``` cblock
M593 F40.5  ; use DAA to cancel ringing at 40.5Hz
```

Note: In firmware 2.02 up to 3.3 the only form of input shaping supported is Dynamic Acceleration Adjustment (DAA). By default, DAA is disabled. If it is enabled, then acceleration and deceleration rates will be adjusted per-move to reduce ringing at the specified frequency. Acceleration limits set by M201 and M204 will still be honoured when DAA is enabled, so DAA will only ever reduce acceleration. Therefore your M201 and M204 limits must be high enough so that DAA can reduce the acceleration to the optimum value. Where possible DAA reduces the acceleration or deceleration so that the time for that phase is the period of the ringing. If that is not possible because of the acceleration limits, it tries for 2 times the period of the ringing.

### Notes

- Input shaping not working for your printer? Check this:

  - High X and Y jerk values are an issue for all types of Input Shaping because the theory behind IS assumes no jerk. Therefore you should set the X and Y jerk limits only as high as necessary to allow curves to be printed smoothly. Users report that jerk values of 5mm/s (300mm/min) seem to allow IS to work, and curves to print smoothly, though test that it works for you.
  - Another cause of IS not working is mesh compensation with a fine mesh and low acceleration. This splits the acceleration and deceleration parts of a move across multiple segments, which makes it difficult for RRF to apply IS.
  - A third cause is short accelerate/decelerate moves. In RRF 3.6.0 and later, input shaping is applied to short moves and to segmented moves, so this cause and the previous one apply only to RRF 3.5 and earlier.

- Input shaping is most useful to avoid exciting low-frequency ringing, for which S-curve acceleration is ineffective and may make the ringing worse. High-frequency ringing would be better countered by using S-curve acceleration; however, low-frequency ringing is more of a problem in most 3D printers.

- The ringing frequencies are best measured using an accelerometer, for which support is provided in RRF 3.3 and later.

- If you don't have an accelerometer, take a print that exhibits ringing on the perimeters (for example a cube), preferably printed single-wall or external-perimeters-first. Divide the speed at which the outer perimeter was printed (in mm/sec) by the distance between adjacent ringing peaks (in mm). When measuring the distance between peaks, ignore peaks close to the corner where the ringing started (these peaks will be spaced more closely because the print head will have been accelerating in that area).

- Cartesian and CoreXY printers will typically have different frequencies of ringing for the X and Y axes. In this case it is usually best to aim to cancel the lower ringing frequency. If the frequencies are not much different, in a moving-bed Cartesian printer you can reduce the higher ringing frequency by adding mass to that axis or reducing belt tension on that axis. Note that X axis ringing causes artefacts predominantly on the Y face of the test cube, and vice versa.

- Keep in mind that you have to retune Pressure Advance after you have configured Input Shaping. The Pressure Advance will differ from shaper to shaper and from frequency to frequency.

- See also: <a href="/User_manual/Connecting_hardware/Sensors_Accelerometer" class="is-internal-link is-valid-page" target="_blank">Connecting an accelerometer</a> and <a href="/User_manual/Tuning/Input_shaping" class="is-internal-link is-valid-page" target="_blank">Input shaping</a>

## M594: Enter/Leave Height Following mode

*In RRF 3.7 and later, supported on Duet 3 MB6HC and MB6XD only*

Height following mode allows the Z position of the tool to be controlled by a PID controller using feedback from a sensor. See also <a href="/User_manual/Reference/Gcodes/M951" class="is-internal-link is-valid-page" target="_blank">M951</a> for configuration.

### Parameters

- **Pn** P1 = enter height following mode, P0 = leave height following mode
- **Snn** (optional, used with P1) Sensor value to maintain, default 1.0
- **Znn.n:nn.n** (optional, used with P1) Minimum and maximum permitted Z values, replacing those set by M951

### Notes

If a movement command (e.g. G1) explicitly mentions the Z axis while height following mode is active, existing moves in the pipeline will be allowed to complete and the machine allowed to come to a standstill. Then height following mode will be terminated and the new move executed.

M594 without the P parameter reports whether height following mode is active.

## M595: Set movement queue length

*Supported in RRF 3.2 and later.*

Different features of motion control firmware may have competing demands on microcontroller RAM. In particular, operations that use many short segments (e.g. laser rastering) need longer movement queues than typical 3D printing, but have fewer motors to control. This command allows the movement queue parameters to be adjusted so that the queue can be lengthened if necessary, or kept short if a long movement queue is not needed and there are other demands on RAM.

### Parameters

- **Pnn** Maximum number of moves held in the movement queue. RepRapFirmware uses this value to determine how many DDA objects to allocate.
- **Snn** (optional, RRF 3.5 and earlier) Number of pre-allocated per-motor movement objects. If the number of pre-allocated objects is insufficient, RepRapFirmware will attempt to allocate additional ones dynamically when they are needed. RRF 3.6.0 and later ignore this parameter.
- **Rnnn** Grace period in milliseconds (supported in RRF 3.3 and later). When filling the movement queue from empty, the system waits for this amount of time after the last movement command was received before starting movement. This is to allow the movement queue to fill more before movement is started when commands are received from USB, Telnet or another serial channel. It should not be needed when processing a GCode file from the SD card.
- **Qn** (optional, RRF3.3 and later) Movement queue number, default 0. Some builds of RRF have a secondary movement queue. You can configure the length of that queue by specifying Q1.

### Notes

M595 without any parameters reports the length of the movement queue, the number of per-motor movement objects allocated (RRF 3.5 and earlier) and the grace period.

## M596: Select movement queue number

*Supported from firmware version 3.5 on Duet 3 main boards, except the Duet 3 Mini in RRF 3.7 and later*

### Parameters

- **Pnn** Movement queue number. Queues are numbered 0 (the default queue), 1, ...

### Description

This command is supported in RepRapFirmware 3.5 and later builds that can execute moves on different axis systems asynchronously, for example for concurrent processing of two or more actions. It specifies that subsequent GCode commands from this input channel should be routed to the specified movement queue and the tool associated with that queue.

### Notes

- The number of available queues is firmware-dependent but will typically be 2. Before using a movement queue other than queue 0 it may be necessary to use M595 to increase the length of that queue, because the default length of movement queues other than the primary one may be quite short.
- At the start of a file print, queue 0 is selected automatically.
- M596 without the P parameter reports the current movement queue number for the input channel that the command was received on.
- See <a href="/User_manual/RepRapFirmware/Multiple_motion_systems" class="is-internal-link is-valid-page">Multiple Motion Systems</a> for more information.

## M597: Collision avoidance

*Supported from firmware version 3.5 on Duet 3 main boards, except the Duet 3 Mini in RRF 3.7 and later*

### Parameters

- X,Y...aaa First axis identifier and value
- U,V...bbb Second axis identifier and value

### Description

This configuration command is intended for use in systems having multiple tool heads that can be moved independently and asynchronously. The axis letters must be different from each other, and so must the values of aaa and bbb. Normally, aaa will be zero and bbb will be positive. The command specifies that the machine position of the axis with the higher value must always be at least the difference in values greater than the position of the other axis. If this is not the case, the job will be aborted prior to starting the first move that would cause the conflict.

### Example

\

``` cblock
M597 V0 Y23.5
```

In the above example, the position of the Y axis must always be at least 23.5mm greater than the position of the V axis.

When Y and V are driven by independent motion systems and executing moves independently, in any block of GCode between synchronisation points, using this example, the minimum of all Y coordinates inside the block (including the initial Y coordinate) must be at least 23.5mm greater than the maximum of all V coordinates inside the block. If this is not the case, the job will be aborted prior to starting the first move that would cause the conflict.

## M598: Synchronise motion systems

*Supported from firmware version 3.5 on Duet 3 main boards, except the Duet 3 Mini in RRF 3.7 and later*

### Parameters

None

### Description

This command is used in print files when multiple movement systems are being used (see the M596 command). It causes all motion systems to complete all queued movements and execute no further instructions until they have all reached this command and are ready to proceed. See <a href="/User_manual/RepRapFirmware/Multiple_motion_systems" class="is-internal-link is-valid-page">Multiple Motion Systems</a> for more information.

## M599: Define keepout zone

*Supported in firmware version 3.5.0 and later on Duet 3 main boards*

### Parameters

- **Pn** Keepout zone number, default 0
- **Sn** (optional) S1 = activate keepout zone (default if any axes are specified), S0 = deactivate keepout zone
- **X,Y...aaa:bbb** Axis identifier and limits for that axis

### Example

\

``` cblock
M599 X10:25 Y0:20
```

### Description

This command establishes a "no entry" zone for the toolhead reference point. If any G0/G1/G2/G3 move attempts to move the toolhead inside the no entry zone, the job will be aborted with an error message.

The X, Y etc. coordinates are machine coordinates, i.e. the area which the tool head reference point is not allowed to enter.

### Notes

- You may specify any number of axes, up to the number that the machine has.
- If no axes are specified and the S parameter is not provided then the parameters and enabled/disabled state of the existing keepout zone will be reported.
- Movement commands (G0, G1, G2 and G3) will normally be checked before starting the move.
- The number of keepout zones supported is implementation-dependent. In RRF 3.5.0 and later only one is supported.

## M600: Filament change pause

*Supported in firmware 2.02 and later.*

This command behaves like <a href="/User_manual/Reference/Gcodes/M226" class="is-internal-link is-valid-page" target="_blank">M226</a> except that if macro file filament-change.g exists in /sys on the SD card, it is run in preference to pause.g.

## M606: Fork input file reader

### Parameters

- **S\[mode\]** Mode, must be 1 (other values are reserved for future use).

### Example

`M606 S1 ; Fork input reader`

### Description

If the S1 parameter is present and the command occurs within a job from SD card or other storage media, or within a macro file invoked by such a job, it causes the input stream to be forked. From that point on, each motion system can read and execute commands from the job file and any macro files invoked by it independently of other motion systems. In consequence, when the movement queue of one motion system becomes full, or one motion system is waiting for a tool change or other action to complete, the other motion system(s) can still read and execute commands.

### Notes

- This command is only supported on firmware configurations that support two or more motion systems that execute asynchronously with respect to each other. In RRF 3.7 these are the Duet 3 MB6HC and MB6XD.
- When the input stream is forked, all local variables belonging to the un-forked input stream are copied to the fork(s). If the command occurs in a macro then the return stack is also copied to the forks, so that each fork will execute the remainder of all the macro files in the stack.
- In the event that this command with the S1 parameter is executed from a job file when the input stream has already been forked, it is ignored.
- If the S1 parameter is present and the command is used from an input channel other than a file stream then a warning is issued but it is otherwise ignored.
- If this command is run without the S parameter then the firmware just reports whether the input stream that runs stored jobs has been forked.
- See also the <a href="/User_manual/Reference/Gcodes/M596" class="is-internal-link is-valid-page">M596</a> command that selects a motion system, and the <a href="/User_manual/Reference/Gcodes/M598" class="is-internal-link is-valid-page">M598</a> command which is used to synchronise forked input streams at a particular point in the file.
- See <a href="/User_manual/RepRapFirmware/Multiple_motion_systems" class="is-internal-link is-valid-page">Multiple Motion Systems</a> for more information.

## M650: Set peel move parameters

This command is sent by nanoDLP to set the parameters for the peel move used after curing a layer. If you use RepRapFirmware 2.03 or later with nanoDLP, create an empty M650.g file in the /sys folder of the SD card so that RRF will ignore it without emitting an error message.

## M651: Execute peel move

This command is sent by nanoDLP to execute a peel move after exposing a layer. To use RepRapFirmware 2.03 or later with nanoDLP, create a macro file M651.g in the /sys folder of the SD card and populate it with the commands needed to execute the peel move.

## M655: Send request to custom CAN-connected expansion board

*Supported from firmware version 3.6.0*

### Parameters

- **Bnn** CAN address of target board
- **C"nn.string"** Reduced string parameter, for example CAN address and port name
- **A"string"** Normal string parameter
- **Pnnn** Unsigned integer parameter, maximum 65535
- **R** and/or **S** Signed integer parameters
- **E** and/or **F** Floating point parameters

### Examples

\

``` cblock
M655 B10 C"hello world" P1 R-4 E0.123
M655 C"10.pump" P0 S22 F42.1
```

### Description

This command allows standard main board firmware builds to control features on custom CAN-connected expansion boards in situations where standard commands such as M950 and M42 are not suitable, for example because they do not provide sufficient parameters. The main board firmware expects to receive a standard reply to it.

### Notes

- All parameters are optional, except that at least one of B or C must be present. If both are present, the B parameter selects the target board.
- If the B parameter is not present, the C parameter must start with the CAN address of the target board followed by a period. It will be "reduced" by removing this prefix and any underscores or hyphens and converting all characters to lowercase before sending the request to the target board.
- The total number of bytes occupied by the parameters provided, excluding the B parameter and after reducing the C parameter, must not exceed 60. The number of bytes in a string parameter is the number of bytes in the UTF8-encoded string plus 1. The P parameter occupies 2 bytes and the signed integer and float parameters occupy 4 bytes each.

## M665: Set delta configuration

Set the delta calibration variables.

### Parameters

- **Lnnn** or **Lnnn:nnn:...** Diagonal rod length
- **Rnnn** Delta radius
- **Bnnn** Safe printing radius
- **Hnnn** Nozzle height above the bed when homed after allowing for endstop corrections
- **Xnnn** X tower position correction
- **Ynnn** Y tower position correction
- **Znnn** Z tower position correction

### Examples

\

``` cblock
M665 L250 R160 B80 H240 X0 Y0 Z0
```

### Notes

- The **X**, **Y** and **Z** parameters are the X, Y and Z tower angular offsets from the ideal (i.e. equilateral triangle) positions, in degrees, measured counterclockwise looking down on the printer.

- In RRF 2.03 and later, multiple **L** values can be provided, for example:\
  \

  ``` cblock
  L260.1:260.2:260.0
  ```

  The values are the lengths of the rods to the X, Y and Z towers respectively. If more than 3 values are provided, the firmware assumes that there are as many towers as L values up to the maximum supported (currently 6). The XY coordinates of the additional towers must be defined subsequently using the M669 command. If only one L value is provided, the machine is assumed to have 3 towers with all rods having the same length.

- M665 kinematics parameters are saved to config-override.g using `M500`, depending on selected kinematics. Calibration parameters for LinearDelta, RotaryDelta and Hangprinter are saved.

- If linear delta kinematics is not selected, an M665 command with an L parameter selects it.

## M666: Set delta endstop adjustment

Sets delta endstop adjustments.

### Parameters

- **Xnnn** X axis endstop adjustment
- **Ynnn** Y axis endstop adjustment
- **Znnn** Z axis endstop adjustment
- **Unnn**, **Vnnn**, **Wnnn** Endstop adjustments for the fourth, fifth and sixth towers, if M665 has configured more than 3 towers
- **Annn** X bed tilt in percent (RRF 1.16 and later)
- **Bnnn** Y bed tilt in percent (RRF 1.16 and later)

### Examples

\

``` cblock
M666 X-0.1 Y+0.2 Z0
```

### Notes

- Positive endstop adjustments move the head closer to the bed when it is near the corresponding tower. Endstop corrections are expressed in mm.
- M666 parameters are saved to config-override.g using `M500`, depending on selected kinematics. Calibration parameters for LinearDelta, RotaryDelta and Hangprinter are saved.
- For rotary delta kinematics, only the X, Y and Z parameters are used.

## M667: Select CoreXY or related mode

*This command is deprecated from RRF 2.03, and removed from RRF 3.5 and later.* Use <a href="/User_manual/Reference/Gcodes/M669" class="is-internal-link is-valid-page" target="_blank">M669</a> instead.

### Parameters

- **Snnn** CoreXY mode
- **Xnnn** X axis scale factor (RRF 2.02 and earlier)
- **Ynnn** Y axis scale factor (RRF 2.02 and earlier)
- **Znnn** Z axis scale factor (RRF 2.02 and earlier)

### Order dependency

- M667 must come earlier in config.g than any M671 command.

### Examples

\

``` cblock
M667 S1
```

### Notes

- M667 S0 selects Cartesian mode (unless the printer is configured as a delta using the M665 command). Forward motion of the X motor moves the head in the +X direction. Similarly for the Y motor and Y axis, and the Z motor and Z axis. This is the default state of the firmware on power up.
- M667 S1 selects CoreXY mode. Forward movement of the X motor moves the head in the +X and +Y directions. In firmware 1.19 and later, forward movement of the Y motor moves the head in the +X and -Y directions.
- M667 S2 selects CoreXZ mode. Forward movement of the X motor moves the head in the +X and +Z directions. In firmware 1.19 and later, forward movement of the Z motor moves the head in the -X and +Z directions.
- In versions of RRF prior to 2.03, additional parameters X, Y and Z may be given to specify factors to scale the motor movements by for the corresponding axes. For example, to specify a CoreXZ machine in which the Z axis moves 1/3 of the distance of the X axis for the same motor movement, use M667 S2 Z3. The default scaling factor after power up is 1.0 for all axes.
- In RRF 2.03 and later the XYZ parameters are no longer supported. Use the M669 XYZ parameters to alter the movement matrix instead.
- To change the motor directions, see the M569 command.

## M669: Set kinematics type and kinematics parameters

Selects the specified kinematics, then uses the other parameters to configure it. If the K parameter is missing then the other parameters are used to update the configuration data for the current kinematics. If no parameters are given then the current kinematics and configuration parameters will be reported.

RepRapFirmware 2.03 and later can support any kinematics for which the movement of each axis is a linear combination of the movement of the motors. The relationship between axis movement and motor movement is defined by a matrix. So K0, K1, K2, K5, K8 and K11 all select the same kinematics, but with different default matrices.

### Parameters

RRF 3.7.0 and later:

RRF 3.6.x and earlier:

- **K"*name*"** Kinematics type. "*name*" must be one of: "cartesian", "coreXY", "coreXZ", "linearDelta", "scara", "coreXYU", "hangprinter", "polar", "coreXYUV", "fiveBarScara", "rotaryDelta", "markForged" or a custom kinematics name if using a custom build of RRF with additional kinematics support.

##### Notes

- Not all standard builds of RRF support all kinematics.
- Duet 2 is not supported by RRF 3.7
- The K parameter may also be one of the kinematics numbers supported by RRF 3.6 and earlier. However, this form of M669 is deprecated and may not be supported in future firmware versions.

- **Knnn** Kinematics type: 0 = Cartesian, 1 = CoreXY, 2 = CoreXZ, 3 = linear delta, 4 = serial SCARA, 5 = CoreXYU, 6 = Hangprinter, 7 = polar, 8 = CoreXYUV, 9 = five-bar parallel SCARA, 10 = rotary delta, 11 = Markforged

##### Notes

- Not all standard builds of RRF support all kinematics. RRF 3.6.x and earlier builds for Duet 2 support a limited number.

Cartesian, CoreXY/XZ/XYU/XYUV, Markforged

Linear Delta

Serial SCARA

Polar

Five-bar parallel SCARA

Rotary Delta

*RRF 2.03 and later only*

##### Parameters

- **Xnn:nn:nn...** Motor movement coefficients required to move X axis (first row of matrix)
- **Ynn:nn:nn...** Motor movement coefficients required to move Y axis (second row of matrix)
- **Znn:nn:nn...** Motor movement coefficients required to move Z axis (third row of matrix)
- **Unn:nn:nn..., Vnn:nn:nn... etc.** Motor movement coefficients required to move U, V... axes (fourth and subsequent rows of matrix)
- **Snnn** Segments per second (RRF 3.3 and later)
- **Tnnn** Minimum segment length (mm) (RRF 3.3 and later)

##### Order dependency

M669 must come earlier in config.g than any <a href="/User_manual/Reference/Gcodes/M671" class="is-internal-link is-valid-page" target="_blank">M671</a> command.

##### Notes

- All these parameters are optional. The movement coefficient matrices are initialised to suitable values for the kinematics type you selected in the M667 or M669 command, but you can modify them using these parameters. If you send M669 with no parameters, the existing matrix will be reported.
- When CoreXZ kinematics is selected, the default matrix assumes there is a 3:1 reduction on the Z axis, as in the original CoreXZ design described on the <a href="https://reprap.org/forum/read.php?2,377858" class="is-external-link" target="_blank" rel="noreferrer">RepRap forums here</a>. If your CoreXZ printer has a different reduction or no reduction then you will need to use the Z parameter to change the Z line of the matrix. For example, if there is no Z reduction then use Z1:0:-1.
- A modified line overrides the default for that axis row. For example, sending `M669 K0 X1:0:1 Y0:1:0 Z1:0:-1` produces a CoreXZ matrix, not a Cartesian matrix (the K0 is completely overridden in a 3-axis system). To that end, if you are using a modified matrix, it is best to fully specify the matrix to avoid confusion. If you fully override the matrix, the "K" parameter can be any of the linear K parameters.
- In RRF 3, segmentation is not normally used unless the S and/or T parameter is given. Segmenting moves is useful when faster pause response is wanted. In RRF 3.7 and later, pause and M221 extrusion factor changes act on queued moves that have not yet been committed, so segmentation also makes M221 changes take effect sooner. For example, M669 S10 gives segments of about 100ms and M669 S20 gives segments of about 50ms.
- Unlike some other firmwares, for CoreXY and similar kinematics RRF allows for the fact that the maximum speed and acceleration the machine is capable of varies with the direction of the move. This means that for best performance you should use higher M201 and M203 values in RRF than in those firmwares. See <a href="/User_manual/Machine_configuration/Configuration_coreXY#drives-and-axes" class="is-internal-link is-valid-page">Configuring RepRapFirmware for CoreXY Printer</a>
- For more information on configuring a machine with specific kinematics, see <a href="/User_manual/Machine_configuration" class="is-internal-link is-valid-page">Machine configuration</a>
- Segmentation must be less than half a mesh bed levelling segment (i.e. if the M557 S value is 10, segmentation T value needs to be \<5).

##### Examples

Response to M669 (no parameters) on a simple Cartesian machine:\
\

``` cblock
M669
Kinematics is cartesian, no segmentation, matrix:
1.00 0 0
0 1.00 0
0 0 1.00
```

CoreXY with extra Markforged U axis (see <a href="https://forum.duet3d.com/post/136554" class="is-external-link" target="_blank" rel="noreferrer">this forum post</a> for an example):\
\

``` cblock
M669 K1 X1:1:0:0 Y1:-1:0:-1 Z0:0:1:0 U0:0:0:1
```

Note that the U motor values in the X, Y, Z and U parameters come after the Z motor values. M669 reports:\
\

``` cblock
M669
Kinematics is coreXY, no segmentation, modified matrix:
1.00 1.00 0 0
1.00 -1.00 0 -1.00
0 0 1.00 0
0 0 0 1.00
```

*RRF 2.03 and later only*

##### Parameters

- **Xnn:nn:nn...** X coordinates of the additional towers, relative to machine centre. Give one value for each tower after the third, as set by the number of M665 L values.
- **Ynn:nn:nn...** Y coordinates of the additional towers, relative to machine centre. Give one value for each tower after the third, as set by the number of M665 L values.
- **Snnn** Segments per second (RRF 3.3 and later)
- **Tnnn** Minimum segment length (mm) (RRF 3.3 and later)

##### Notes

- This is used when a 4th axis is added to a linear Delta, to carry the extruder and follow in Z. It specifies the XY offsets of the extruder outputs on additional towers, relative to machine centre in the M669 command. See <a href="/User_manual/Machine_configuration/Configuration_linear_delta#adding-additional-towers-to-carry-flying-extruders" class="is-internal-link is-valid-page" target="_blank">Adding additional towers to carry flying extruders</a>.
- In RRF 3.6.0 and later, delta kinematics now uses segmentation. The default segmentation parameters (max 100 segments/second, minimum segment length 0.2mm) should be suitable for most delta printers. In earlier versions of RRF 3.x, segmentation is not used unless the S and/or T parameter is given. Segmenting moves is useful when faster pause response is wanted.
- For more information on configuring a machine with specific kinematics, see <a href="/User_manual/Machine_configuration" class="is-internal-link is-valid-page">Machine configuration</a>

##### Parameters

- **Pnnn** Proximal arm length (mm)
- **Dnnn** Distal arm length (mm)
- **Annn:nnn** Proximal arm joint movement minimum and maximum angles, in degrees counterclockwise seen from above relative to the X axis
- **Bnnn:nnn** Proximal-to-distal arm joint movement minimum and maximum angles, in degrees counterclockwise seen from above relative to both arms in line
- **Cnnn:nnn:nnn** Crosstalk factors. The first component is the proximal motor steps to equivalent distal steps factor, the second is the proximal motor steps to equivalent Z motor steps factor, and the third component is the distal motor steps to equivalent Z motor steps factor.
- **Rnnn** (optional, RRF 2.03 and later only) Minimum permitted printing radius from the proximal axis. If not specified, it will be calculated to be slightly larger than the distance between nozzle and proximal axis when the distal axis is homed.
- **Snnn** Segments per second (because smooth XY motion is approximated by means of segmentation)
- **Tnnn** Minimum segment length (mm) (because smooth XY motion is approximated by means of segmentation)
- **Xnnn** X offset of bed origin from proximal joint
- **Ynnn** Y offset of bed origin from proximal joint

##### Examples

\

``` cblock
M669 K4 P300 D250 A-90:90 B-135:135 C0:0:0 S100 X300 Y0
```

##### Notes

- The minimum and maximum arm angles are also the arm angles assumed by the firmware when the homing switches are triggered. If the P, D, A and B parameters are not given, P and D default to 100mm, A defaults to -90:90 and B defaults to -135:135. The C, X and Y parameters default to zero, and the segmentation parameters default to firmware-dependent values.
- If the range of the A or B angles is greater than 360 degrees, RRF treats that joint as able to rotate continuously.
- For more information on configuring a machine with specific kinematics, see <a href="/User_manual/Machine_configuration" class="is-internal-link is-valid-page">Machine configuration</a>

##### Parameters

- **Annn** Maximum turntable acceleration in degrees per second^2
- **Fnnn** Maximum turntable speed in degrees per second
- **Hnnn** Radius of the nozzle from the centre of the turntable when the radius arm homing switch is triggered
- **Raaa:bbb** Minimum (aaa) and maximum (bbb) radius on the turntable reachable by the nozzle.
- **Snnn** Segments per second (because smooth XY motion is approximated by means of segmentation)
- **Tnnn** Minimum segment length (mm) (because smooth XY motion is approximated by means of segmentation)
- **Xnnn** X offset of bed origin from turntable centre (not yet implemented)
- **Ynnn** Y offset of bed origin from turntable centre (not yet implemented)

##### Notes

- The **A** and **F** parameters only apply to normal moves, not to G1 H2 (individual motor) moves. The intention is that when printing well away from the centre, the normal X and Y limits set by M201 and M203 are sufficient. When printing at a small radius, movement may need to be slowed down to limit the turntable speed and acceleration.
- There is currently no facility for offsetting the radius arm sideways from the centre of rotation of the turntable, or for moving the origin.
- For more information on configuring a machine with specific kinematics, see <a href="/User_manual/Machine_configuration" class="is-internal-link is-valid-page">Machine configuration</a>

##### Parameters

- **Xaaa:bbb** X coordinates of the left and right actuators
- **Yaaa:bbb** Y coordinates of the left and right actuators
- **Paaa:bbb** Lengths of the left and right proximal arms (mm)
- **Daaa:bbb** or **Daaa:bbb:ccc:ddd** Lengths of the left and right distal arms (mm), optionally followed by the lengths of the left and right cantilevered arms (default 0). In RRF 3.6.3 and earlier, D must have four values.
- **Ln** Working mode 1, 2 or 4, default 1
- **Baaa:bbb** Angles of the left and right actuators in degrees when the homing switches are triggered. The default depends on the working mode: 20:10 for L1, 110:20 for L2 and 110:100 for L4.
- **Aaaa:bbb:ccc:ddd:eee:fff** Minimum and maximum angles in degrees between the two distal arms, then between the left proximal and distal arms, then between the right proximal and distal arms. Default 15:165:0:360:0:360.
- **Caaa:bbb:ccc:ddd** Minimum and maximum angles in degrees of the left actuator, then of the right actuator. Default 10:170:10:170.
- **Zaaa:bbb:ccc:ddd** (optional) Printable rectangle, given as the X and Y coordinates of one corner followed by the X and Y coordinates of the opposite corner
- **Snnn** Segments per second (because smooth XY motion is approximated by means of segmentation)
- **Tnnn** Minimum segment length (mm) (because smooth XY motion is approximated by means of segmentation)

##### Notes

- If any of the X, Y, P, D, L, B, A, C and Z parameters is given, then X, Y, P and D must all be given. Any of the L, B, A, C and Z parameters that are not given revert to their default values.
- In RRF 3.6.3 and earlier, X, Y, P and D must be given in every M669 command for this kinematics, so M669 without parameters reports an error instead of the configuration.
- For more information, see <a href="/User_manual/Machine_configuration/Configuration_five_bar_parallel_scara" class="is-internal-link is-valid-page">Configuration Five Bar Parallel Scara Printer</a>

##### Parameters

- **Uaaa:bbb:ccc** Lengths of the X, Y and Z arms (mm), measured between each inner bearing and the midpoint of the outer joints. If one value is given, it is used for all three arms. Default 100.
- **Laaa:bbb:ccc** Lengths of the X, Y and Z rod pairs (mm), measured between joint centres. If one value is given, it is used for all three rod pairs. Default 200.
- **Haaa:bbb:ccc** Effective heights (mm) of the upper arm bearings above the effector joints when the effector is at Z=0. If one value is given, it is used for all three bearings. Default 250.
- **Aaaa:bbb** Minimum and maximum arm angles, in degrees above the horizontal. The maximum angle is also the angle at which the homing switches trigger. Default -45:45.
- **Rnnn** Delta radius (mm), default 50
- **Bnnn** Printable radius (mm), default 80
- **Xnnn, Ynnn, Znnn** Corrections to the angles of the X, Y and Z arm inner joints relative to the standard angles of -150, -30 and +90 degrees, in degrees counterclockwise seen from above. Default 0.
- **Snnn** Segments per second
- **Tnnn** Minimum segment length (mm)

##### Notes

- Rotary delta kinematics uses segmentation by default (100 segments/second, minimum segment length 0.2mm).
- For more information, see <a href="/User_manual/Machine_configuration/Configuration_rotary_delta" class="is-internal-link is-valid-page">Configuring RepRapFirmware for a Rotary Delta</a>

## M670: Set IO port bit mapping

### Parameters

- **Pnn:nn:nn...** - List of up to 16 port numbers that bits 0, 1, 2... control. In RRF2.x and earlier these are logical port numbers. In RRF 3.6.0 and later these are GpOut port numbers that have previously been assigned using M950. RRF 3.x versions before 3.6.0 do not use this parameter.
- **Cnnn** - Up to 16 pin name(s) to be controlled. Used only in RRF3.x versions before 3.6.0. See <a href="/User_manual/RepRapFirmware/Migration_RRF2_to_RRF3#pin-names" class="is-internal-link is-valid-page" target="_blank">Pin Names</a>
- **Tnnn** - Port switching time advance in milliseconds

### Examples

\

``` cblock
M670 T5 P220:221:222                      ; RRF 2.x
M670 T5 C"sx1509b.0+sx1509b.1+sx1509b.2"  ; RRF 3.x prior to 3.6.0
M670 T5 P2:3:8                            ; RRF 3.6.0 or later
```

### Notes

- RepRapFirmware 1.19 and later provides an optional P parameter on the G1 command to allow I/O ports to be set to specified states for the duration of the move. The argument to the P parameter is a bitmap giving the required state of each port. The M670 command specifies the mapping between the bits of that argument and logical port numbers. Optionally, the T parameter can be used to advance the I/O port switching a short time before the corresponding move begins.
- In RRF3 prior to version 3.6.0, the P parameter is removed. Use the C parameter to specify the pin names to be used.
- In all versions of RRF3 the ports or pins specified must be on the main board, not on a CAN-connected expansion board. On Duet 2 some or all of the ports may be on a DueX or additional SX1509B chip.

## M671: Define positions of Z pivot points or bed levelling screws

Informs the firmware of the positions of the pivot points, where the bed or gantry connects to the Z axis.

### Parameters

- **Xnn:nn:nn...** List of between 2 and 4 X coordinates of the pivot points
- **Ynn:nn:nn...** List of between 2 and 4 Y coordinates of the pivot points
- **Snn** Maximum correction allowed for each pivot point in mm (optional, default 1.0)
- **Pnnn** Pitch of the bed levelling screws (not used when bed levelling using multiple independently-driven Z motors). Defaults to 0.5mm, which is correct for M3 bed levelling screws.
- **Fnn** Fudge factor, default 1.0

### Order dependency

M671 must come later in config.g than any command that changes the kinematics, e.g. <a href="/User_manual/Reference/Gcodes/M667" class="is-internal-link is-valid-page" target="_blank">M667</a> or <a href="/User_manual/Reference/Gcodes/M669" class="is-internal-link is-valid-page" target="_blank">M669</a>.

### Examples

\

``` cblock
M671 X-15.0:100.0:215.0 Y220.0:-20.0:220.0 ; Z pivot points are at (-15,220), (100,-20) and (215,220)
```

### Notes

- M671 is used to define the **pivot points** of the bed or gantry where it connects to the Z axis. These pivot points are often at each leadscrew, but may also be offset from the leadscrews, if the bed/gantry rests on a carriage extending out from the leadscrew, for example on a kinematic mount.

- When this command is used to define the pivot point positions, the numbers of X and Y coordinates must both be equal to the number of drivers used for the Z axis (see the <a href="/User_manual/Reference/Gcodes/M584" class="is-internal-link is-valid-page" target="_blank">M584</a> command). This allows the firmware to perform bed levelling by adjusting the Z motors individually after bed probing. See the <a href="/User_manual/Reference/Gcodes/G32" class="is-internal-link is-valid-page" target="_blank">G32</a> command.

- The X and Y coordinates in M671 are measured from the origin X0,Y0 set by <a href="/User_manual/Reference/Gcodes/M208" class="is-internal-link is-valid-page" target="_blank">M208</a>.

- The order of the X and Y coordinates is important; they relate to the order the motor drivers are defined in the <a href="/User_manual/Reference/Gcodes/M584" class="is-internal-link is-valid-page" target="_blank">M584</a> command. The first defined motor in M584 should be the first defined coordinates for X and Y in M671, and so on. For example, if you have M584 Z3:4:5 and M671 X\[a\]:\[b\]:\[c\] Y\[a\]:\[b\]:\[c\], the positions of X and Y for the motor on Z3 are defined by X\[a\],Y\[a\], Z4 by X\[b\],Y\[b\], and Z5 by X\[c\],Y\[c\].

- The firmware algorithm assumes perfect gimbal joints at the pivot point, so that the bed is completely free to adopt the plane (or the twisted plane if there are 4 points) defined by the pivot points. In real printers this is rarely the case and the corrections are insufficient to level the bed, so multiple G32 commands need to be sent if the bed is a long way off level. The F parameter allows for the corrections calculated by the firmware to be multiplied by a factor so as to achieve faster convergence in this situation.

- For more information on setting up bed levelling, see <a href="/User_manual/Connecting_hardware/Z_probe_auto_levelling" class="is-internal-link is-valid-page">Bed levelling using multiple independent Z motors</a>

- For machines without multiple independently-driven Z axes, this command can also be used to define the positions of the bed levelling screws instead. Then bed probing can be used to calculate and display the adjustment required to each screw to level the bed. The thread pitch (P parameter) is used to translate the height adjustment needed to the number of turns of the levelling screws. See <a href="/User_manual/Connecting_hardware/Z_probe_manual_levelling" class="is-internal-link is-valid-page" target="_blank">Manual Bed Levelling Assistant</a>.

- For printers that print directly onto a desktop and have levelling feet, this command can be used to define the coordinates of the levelling feet, so that bed probing can be used to calculate and display the adjustments needed to the feet. In this case the displayed corrections must be reversed. For example, "0.2 turn down" means the bed needs to be lowered or the printer raised by 0.2 turn at that screw position. See <a href="/User_manual/Connecting_hardware/Z_probe_manual_levelling" class="is-internal-link is-valid-page" target="_blank">Manual Bed Levelling Assistant</a>.

## M672: Program Z probe

This command is for sending configuration data to programmable Z probes such as the Duet3D delta effector, for example to set the sensitivity. The specified command bytes are sent to the probe. The Duet3D probe stores the configuration data in non-volatile memory, so there is no need to send this command every time the probe is used.

### Parameters

- **Snn:nn:nn...** Sequence of 8-bit unsigned values to send to the currently-selected Z probe
- **Knn** (optional) Z probe number, default 0 (supported in RRF 3.01 and later)

### Examples

\

``` cblock
M672 S105:50:205
```

### Notes

For the Duet3D smart effector:

- The programming pin has to be defined in the <a href="/User_manual/Reference/Gcodes/M558" class="is-internal-link is-valid-page" target="_blank">M558</a> command
- To program the sensitivity threshold, send command M672 S105:*aaa*:*bbb*, replacing *aaa* by the desired threshold and *bbb* by 255 - *aaa*. The green LED will flash 4 times if the command is accepted. When you subsequently power up the effector, the green LED will flash three times instead of twice to indicate that a custom sensitivity is being used. Higher values make the sensor less sensitive. The default threshold for the Duet3D Smart Effector is 50.
- To revert to factory sensitivity, send command M672 S131:131. The green LED will flash 5 times if the command is accepted. When you subsequently power up the effector, the green LED will flash twice to indicate that default settings are being used.

See the <a href="/Duet3D_hardware/Accessories/Smart_Effector" class="is-internal-link is-valid-page" target="_blank">Smart effector and carriage adapters for delta printer</a> documentation for more details.

## M673: Align plane on rotary axis

*Supported in RepRapFirmware 2.02 and later.*

This code is intended to align a plane that is mounted on a rotary axis.

### Parameters

- **U,V,W,A,B,C** Rotary axis name on which the plane is mounted
- **Snnn** Factor to multiply the correction amount with (defaults to 1)
- **Fnnn** Feedrate for the correction move

### Examples

\

``` cblock
M673 A
```

### Notes

To make use of this code it is required to take two probe points via <a href="/User_manual/Reference/Gcodes/G30" class="is-internal-link is-valid-page" target="_blank">G30 P</a> first. All axes must be homed.

If no rotary axis is given and at least four probe points have been taken, M673 instead calculates the offset of the rotary axis centre in X or Y and in Z, reports it, and moves the X or Y axis and the Z axis by that offset.

## M674: Set Z to centre point

This code is intended to determine the Z centre point of a workpiece that is mounted on a rotary axis. This code is yet to be implemented.

## M675: Find centre of cavity

This code is intended to find the centre of a cavity that can be measured using a probe. It probes towards the minimum end of the specified axis to find one side of the cavity, backs off a little, and then probes towards the maximum end of the same axis to find the other side.

### Parameters

- **X,Y,Z** Axis to probe on. Any axis can be used, and the axis must be homed.
- **Fnnnn** Probing feedrate. This parameter is mandatory.
- **Rnnn** Distance to back off after finding the minimum before probing for the maximum, sufficient to ensure that the probe stops registering contact. Default 5.
- **Pnnn** Probe number. The P or K parameter is mandatory.
- **Knnn** Probe number, can be used instead of P

### Examples

\

``` cblock
M675 X R2 F1200 P0
```

### Notes

A tool must be selected before this code is run.

How it works:

- Once this code starts, RepRapFirmware will move to the lower end looking for the probe to be triggered.
- Once it is triggered, the lower position is saved and the axis maximum is probed.
- As soon as both triggers have been hit, the centre point is calculated and the machine moves to the calculated point.

## M701: Load filament

RepRapFirmware 1.19 and later implements a filament management mechanism to load and unload different materials. This code may be used to load a material for the active tool.

### Parameters

- *This command can be used without any additional parameters.*
- **Snn** Filament to load
- **Pnn** P0 sets loaded filament without running the filament load script; P1 (default) sets loaded filament and runs the load script (RRF3.6.0 and later)

### Examples

\

``` cblock
M701 S"PLA"
```

### Notes

This code will work only for tools that have exactly one extruder assigned.

When called, the firmware does the following:

- Run the macro file "load.g" in the subdirectory of the given material (e.g. /filaments/PLA/load.g)
- Change the filament name of the associated tool, so it can be reported back to Duet Web Control

If this code is called without any parameters, RepRapFirmware will report the name of the loaded filament (if any).

## M702: Unload filament

*Supported in RepRapFirmware 2.02 and newer.*

This code is intended to unload the previously loaded filament from the selected tool.

### Parameters

- *This command can be used without any additional parameters.*
- **Pnn** P0 sets loaded filament to null without running the filament unload script; P1 (default) sets loaded filament to null and runs the unload script (RRF3.6.0 and later)

### Examples

\

``` cblock
M702
```

### Notes

RepRapFirmware will do the following when called:

- Run the macro file "unload.g" in the subdirectory of the given material (e.g. /filaments/PLA/unload.g)
- Change the filament name of the current tool, so it can be reported back to Duet Web Control

## M703: Configure filament

After assigning a filament to a tool, this command may be used to run /filaments/\<filament name\>/config.g to set parameters such as temperatures, extrusion factor and retract distance. If no filament is loaded, the code completes without a warning.

### Parameters

- *This command can be used without any additional parameters.*

### Examples

\

``` cblock
M703
```

### Notes

If the filaments feature is used, it is recommended to put this code into tpost\*.g to ensure the right filament parameters are set.

## M750: Enable 3D scanner extension

*Not supported in RRF 3.5 and later.*

This code may be used as an OEM extension to enable scanner functionality in the firmware.

### Examples

\

``` cblock
M750
```

### Notes

After a regular start of RepRapFirmware, the 3D scan extension is disabled by default, but if additional scanner components are attached, this code may be used to enable certain OEM functions.

## M751: Register 3D scanner extension over USB

*Not supported in RRF 3.5 and later.*

When a 3D scanner board is attached to the USB port, this code is used to turn on communication between the 3D printer and the scanner board.

### Examples

\

``` cblock
M751
```

### Notes

If the USB connection is removed while the 3D scanner configuration is active, the firmware will disable it again and restore the default communication parameters.

## M752: Start 3D scan

*Not supported in RRF 3.5 and later.*

Instruct the attached 3D scanner to initiate a new 3D scan and to upload it to the board's SD card (i.e. in the "scans" directory).

### Parameters

- Snnn: Length/degrees of the scan
- Rnnn: Resolution (new in RRF 2.0) \[optional, defaults to 100\]
- Nnnn: Scanner mode (new in RRF 2.0) \[optional, 0=Linear (default), 1=Rotary\]
- Pnnn: Filename for the scan

### Examples

\

``` cblock
M752 S300 Pmyscan
```

### Notes

Before the SCAN command is sent to the scanner, the macro file "scan_pre.g" is executed, and when the scan has finished, the macro file "scan_post.g" is run. Be aware that both files must exist to avoid error messages.

## M753: Cancel current 3D scanner action

*Not supported in RRF 3.5 and later.*

Instruct the attached 3D scanner to cancel the current operation. Cancelling uploads is not supported.

### Examples

\

``` cblock
M753
```

## M754: Calibrate 3D scanner

*Not supported in RRF 3.5 and later.*

Calibrates the attached 3D scanner.

### Parameters

- Nnnn: Scanner mode (new in RRF 2.0) \[optional, 0=Linear (default), 1=Rotary\]

### Examples

\

``` cblock
M754
```

Before the calibration is performed by the external scanner, "calibrate_pre.g" is run, and when it is complete, "calibrate_post.g" is executed.

## M755: Set alignment mode for 3D scanner

*Not supported in RRF 3.5 and later.*

Sends the ALIGN ON/OFF command to the attached 3D scanner.

### Parameters

- Pnnn Whether to turn on (\> 0) or off (\<= 0) the alignment feature

### Examples

\

``` cblock
M755 P1
M755 P0
```

### Notes

Some devices turn on a laser when this command is received. If the 'P' parameter is missing, equal to, or less than 0, the alignment feature is turned off. Depending on whether the alignment is turned on or off, either align_on.g or align_off.g is executed before the ALIGN command is sent to the scanner.

## M756: Shutdown 3D scanner

*Not supported in RRF 3.5 and later.*

Sends the SHUTDOWN command to the attached 3D scanner.

### Examples

\

``` cblock
M756
```

## M851: Set Z-Probe Offset (Marlin Compatibility)

*RepRapFirmware 2.02 and later*

### Parameters

- **Znnn** Trigger Z height

### Examples

\

``` cblock
M851 Z-2.3
```

### Notes

M851 is implemented for backwards compatibility with other firmware. It sets the Z probe trigger in the same way as <a href="/User_manual/Reference/Gcodes/G31" class="is-internal-link is-valid-page" target="_blank">G31 Z-nn</a> *(note the sign reversal)*. It also flags the Z-probe G31 parameters as to be saved in config-override.g if the <a href="/User_manual/Reference/Gcodes/M500" class="is-internal-link is-valid-page" target="_blank">M500</a> command is used.

<a href="/User_manual/Reference/Gcodes/G31" class="is-internal-link is-valid-page" target="_blank">G31</a> should be used in preference to M851.

## M905: Set local date and time

*Supported in RepRapFirmware version 1.16 and later.*

Updates the machine's local date and time or reports them if no parameters are specified.

### Parameters

- **Pnnn** Current date in the format YYYY-MM-DD
- **Snnn** Current time in the format HH:MM:SS
- **Tnnn** (Supported by DSF v3.3 and later) Timezone to set (e.g. *Europe/Berlin*)
- **Annn** (Supported by DSF v3.5.3 and later) Automatically set date and time via NTP

### Examples

\

``` cblock
M905 P2016-10-26 S00:23:12
M905 P"2016-10-26" S"00:23:12" T"Europe/Berlin" ; DSF v3.3 and later only
M905 A0 P"2024-09-17" S"15:19:54" T"Europe/Berlin" ; DSF v3.5.3 and later only
```

### Notes

The time should be specified in 24-hour format as in "13:45" instead of 1:45PM.

Timezone setting is only supported by Duets in SBC mode with DSF v3.3 and later.

## M906: Set motor currents

Sets the peak currents to send to the stepper motors for each axis. The values are in milliamps.

### Parameters

- **Xnnn** X drive peak motor current
- **Ynnn** Y drive peak motor current
- **Znnn** Z drive peak motor current
- **Ennn** E drive(s) peak motor current(s)
- **Innn** Motor current idle factor (0..100)
- **Tnnn** Idle time-out in seconds (RRF 3.6.0 and later)

### Order dependency

This command must be later in config.g than any <a href="/User_manual/Reference/Gcodes/M584" class="is-internal-link is-valid-page" target="_blank">M584</a> command.

### Examples

\

``` cblock
M906 X300 Y500 Z200 E350:350
```

### Notes

- RRF uses peak current. Divide by 1.414 for RMS current as used in Marlin implementations for Trinamic drivers
- Current setting on the various Duet boards is as follows:
  - Duet 3 MB6HC, Duet 3 Expansion 3HC, Duet 3 Expansion 1HCL and Duet 3 Motor 23CL are in steps of 25.4mA, rounded to the nearest step.
  - Duet 3 Mini 5+ and Duet 3 Expansion Mini 2+ are in steps of 74mA, rounded down.
  - Duet 3 Toolboard 1LC is in steps of 49.3mA, rounded down.
  - Duet 3 Roto Toolboard is in steps of 50mA, rounded down.
  - INDX Toolboard is in steps of 3.9mA, rounded to the nearest step.
  - Duet 2 WiFi/Ethernet is in steps of 100mA and is rounded down.
- The **I** parameter is the percentage of normal that the motor currents should be reduced to when the printer becomes idle but the motors have not been switched off. The default value is 30% and will always be at least 100mA. Starting from RRF 2.02, setting it to 0 will disable the steppers after timeout like M18\|M84 do and if an axis is related to the motor, throw out the "homing" of it, since it is likely that the position cannot be precisely determined anymore. Note that the idle current is applied globally for all motors and cannot be set per axis.
- Every driver that is assigned must have its current set using M906. Not setting a current will default to a low current (approx 1/32 of the driver max current). However, M906 will report 0 until a current is assigned. Disable the driver explicitly if you do not want any current sent to a driver that is assigned.
- As a rule of thumb, the recommendation is to set M906 to use 60-85% of the rated maximum current for the motor. You can go above or below as needed, and will have to tune for a balance of motor temperature, motor torque, and noise level. You can also use the EMF calculator (<a href="https://www.reprapfirmware.org/" class="is-external-link" target="_blank" rel="noreferrer">reprapfirmware.org</a> and click on EMF calculator) to play with different values to see how it changes behaviour.
- The **T** parameter (RRF 3.6.0 and later) is used to set the idle timeout for all motors (M84 was previously used for this). For example, M906 T10 will idle the stepper motors after 10 seconds of inactivity. Setting `M906 T0` does NOT mean "never idle hold" (i.e. motors stay on all the time, at full current), and T0 is an invalid setting. The correct way to set no idle hold (i.e. motors are 'always on') is to use the M906 I parameter to set the idle hold to the required level, e.g. `M906 I100`.
- RepRapFirmware does not support individual motor settings where an axis has multiple motors connected to different stepper drivers. The first parameter specified will be used for all motors on the axis. You should use identical motors on any axis that has more than one motor to avoid unexpected behaviour. Example: If you have two motors on your Z axis, physically connected to Z and E0 stepper drivers, configured with M584 Z2:3, set M906 Z200, not M906 Z200:200
- When using external drivers, the motor current (M906) is not controlled by firmware configuration. It is set by the external stepper driver, usually using jumpers.
- If the requested current is higher than the maximum current of a driver, the driver uses its maximum current. In RRF 3.7 and later, if the driver is on a Duet 3 main board, M906 then reports an error that names the driver and the current it is limited to.

## M911: Configure auto save on loss of power

*Supported in RepRapFirmware 1.19 and later in standalone mode. Supported in SBC mode in DSF v3.4 and later (see <a href="https://github.com/Duet3D/DuetSoftwareFramework/issues/55" class="is-external-link" target="_blank" rel="noreferrer">here</a>).*

RepRapFirmware 1.20 and later, DSF v3.4 and later

RepRapFirmware 1.19

##### Parameters

- Saaa Auto save threshold in volts. The print will be stopped automatically and resume parameters saved if the voltage falls below this value. Set to around 1V to 2V lower than the voltage that appears at the Duet VIN terminals at full load. A value below 10V disables auto save. The value must be greater than zero.
- Raaa Resume threshold in volts. Must be greater than the auto save voltage. Set to a high value to disable auto resume.
- P"command string" GCode commands to run when the print is stopped.

##### Examples

\

``` cblock
M911 S19.8 R22.0 P"M913 X0 Y0 G91 M83 G1 Z3 E-5 F1000"
```

##### Notes

When the supply voltage falls below the auto save threshold while a print from SD card is in progress, all heaters will be turned off, printing will be stopped immediately (probably in the middle of a move), the position saved, and the specified command string executed. You should typically do the following in the command string:

- If possible, use M913 to reduce the motor current in order to conserve power. For example, on most printers except deltas you can probably set the X and Y motor currents to zero.
- Retract a little filament and raise the head a little. Ideally the retraction should happen first, but depending on the power reserve when low voltage is detected, it may be best to do both simultaneously.

For Duet + SBC, a solid external 5V supply is recommended for the Duet + SBC for this feature to work. When power to the Duet + SBC is cut, the SBC may turn off before the Duet can inform the SBC about the content of resurrect.g, or the SBC may lose power while it's trying to write the content of resurrect.g to the microSD card. An external 5V buck regulator may be sufficient to keep a Duet 3 Mini 5+ and SBC on long enough. For Duet 3 MB6HC, the on-board 5V regulator might not endure long enough for resurrect.g to be written to persistent storage if the Duet powers an SBC as well. Hence we recommend using an external 5V PSU if this feature is configured.

M911 with no parameters displays the current enable/disable state, and the threshold voltages if enabled.

See this page for more details: <a href="/User_manual/Tuning/Resume" class="is-internal-link is-valid-page" target="_blank">Setting up to resume a print after a power failure or planned power down</a>

##### Parameters

- Saaa:bbb:ccc Shutdown threshold (aaa), pause threshold (bbb) and resume threshold (ccc) all in volts, with aaa \< bbb \< ccc

##### Examples

\

``` cblock
M911 S12.0:19.5:22.0
```

##### Notes

Enables auto-pause if the power voltage drops below the pause threshold. The firmware records the current state of the print so that it can be resumed when power is restored and executes the pause procedure to attempt to park the print head using the residual energy in the power supply capacitors. If the supply voltage continues to drop below the shutdown threshold, the firmware disables all heaters and motors and goes into the shutdown state until either the voltage exceeds the resume threshold or the board is reset. In either case, it may be possible to resume the paused print. If the supply voltage does not fall below the shutdown threshold but recovers and exceeds the resume threshold, then the print is resumed automatically.

If any of the three values for the S parameter are zero or negative, or the three values are not in ascending order, then auto-save is disabled.

M911 with no parameters displays the current enable/disable state, and the threshold voltages if enabled.

## M912: Set electronics temperature monitor adjustment

### Parameters

- **Pnnn** Temperature monitor channel, default 0
- **Snnn** Value to be added to the temperature reading in degC

### Examples

\

``` cblock
M912 P0 S10.5
```

### Notes

Many microcontrollers used to control 3D printers have built-in temperature monitors, but they normally need to be calibrated for temperature reading offset. The S parameter specifies the value that should be added to the raw temperature reading to provide a more accurate result.

(Currently only for the CPU on-chip temperature sensor P0. Other P parameters could in the future be added for boards with multiple on-chip sensors)

## M913: Set motor percentage of normal current

This allows motor currents to be set to a specified percentage of their normal values as set by <a href="/User_manual/Reference/Gcodes/M906" class="is-internal-link is-valid-page" target="_blank">M906</a>. It can be used (for example) to reduce motor current during coarse homing, to make homing quieter or to reduce the risk of damage to endstops, and to reduce current while loading filament to guard against the possibility of feeding too much filament. Use M913 again with the appropriate parameters set to 100 to restore the normal currents.

### Parameters

- **X, Y, Z, E** Percentage of normal current to use for the specified axis or extruder motor(s)

### Examples

\

``` cblock
M913 X50 Y50 Z50 ; set X Y Z motors to 50% of their normal current
M913 E30:30 ; set extruders 0 and 1 to 30% of their normal current
```

### Notes

When M913 is executed, it waits for all motion to stop first, except when it is run from the M911 power fail script.

RepRapFirmware does not support individual motor settings where an axis has multiple motors connected to different stepper drivers. The first parameter specified will be used for all motors on the axis. You should use identical motors on any axis that has more than one motor to avoid unexpected behaviour. Example: If you have two motors on your Z axis, physically connected to Z and E0 stepper drivers, configured with M584 Z2:3, set M913 Z50, not M913 Z50:50

## M914: Set/Get Expansion Voltage Level Translator

*This command is supported in the Alligator build of RepRapFirmware only.*

### Parameters

- **Sn** Expansion voltage signal level, n must be 3 or 5

### Examples

\

``` cblock
M914 S5 ; set expansion signal level to 5V
M914 ; report expansion signal voltage level
```

## M915: Configure motor stall detection

This sets the stall detection parameters and optionally the low-load current reduction parameters for TMC2660, TMC2130 or similar driver chips. Use either the P parameter to specify which driver number(s) you want to configure, or the axis names of the axes that those motors drive (the parameters will then be applied to all the drivers associated with any of those axes), or the E parameter to specify extruder numbers.

RRF 3.4 and later

RRF 3.3 and earlier

##### Parameters

- **Pnnn:nnn:...** Drive number(s) to configure
- **X,Y,Z,U,V,W,A,B,C** Axes to configure (alternative to using the P parameter)
- **Ennn:nnn:...** Extruder number(s) to configure (alternative to using the P parameter)
- **Snnn** Stall detection threshold (see notes below)
- **Fn** Stall detection filter mode, 1 = filtered (one reading per 4 full steps), 0 = unfiltered (default, 1 reading per full step)
- **Hnnn** (optional) Minimum motor full steps per second for stall detection to be considered reliable, default 200
- **Tnnn** (optional) Coolstep control register, 16-bit unsigned integer
- **Rn** Action to take on detecting a stall from any of these drivers: 0 = no action (default), 1 = just log it, 2 or 3 = create an event (see notes).

##### Notes

- In RRF 3.6.0, a homing move that uses stall detect endstops will be cancelled and an error message generated if the movement speed is too low for stall detection to be definitely feasible (also if it is too high when using TMC2209 or TMC2240 drivers). There are small speed ranges that will be rejected by this release but may in practice have worked on some boards using previous firmware versions, so please test stall homing after upgrading.
- In RRF 3.4.0 to 3.4.5, motor stalls don't generate events when not printing from SD card. RRF 3.4.6 and later do generate events when not printing from SD card.
- In RRF v3.4 and later, R2 and R3 both cause an event to be created when the driver stalls.
- To handle the event, RRF calls driver-stall.g passing the stalled local driver number in param.D and the CAN address of the board concerned in param.B.
- If file driver-stall.g is not found then the default action is to report it to the console and carry on.
- File rehome.g is no longer used.
- See the <a href="/User_manual/RepRapFirmware/Events" class="is-internal-link is-valid-page" target="_blank">events</a> page for more detail.

##### Parameters

- **Pnnn:nnn:...** Drive number(s) to configure
- **X,Y,Z,U,V,W,A,B,C** Axes to configure (alternative to using the P parameter)
- **Ennn:nnn:...** Extruder number(s) to configure (alternative to using the P parameter)
- **Snnn** Stall detection threshold (see notes below)
- **Fn** Stall detection filter mode, 1 = filtered (one reading per 4 full steps), 0 = unfiltered (default, 1 reading per full step)
- **Hnnn** (optional) Minimum motor full steps per second for stall detection to be considered reliable, default 200
- **Tnnn** (optional) Coolstep control register, 16-bit unsigned integer
- **Rn** Action to take on detecting a stall from any of these drivers: 0 = no action (default), 1 = just log it, 2 = pause print, 3 = pause print, execute /sys/rehome.g, and resume print.

### Order dependency

If this command refers to any axes other than X, Y and Z then it must appear later in config.g than the M584 command that creates those additional axes.

### Examples

\

``` cblock
M915 P0:2:3 S10 F1 R0
M915 X Y S5 R2
```

### Notes

- **S parameter** For most drivers, values range from -64 to +63. For TMC2209 drivers (Duet 3 Mini 5+, Duet 3 Toolboard 1LC) values range from -128 to +127. Lower values make stall detection more sensitive. Values below -10 are not recommended. S3 is a good starting point for many motors.
- **T parameter**
  - For all versions of RRF before 3.5.0, on TMC2160/5160/2240, the T parameter is not processed correctly, and might affect whether stalls are recognised instead of setting the coolstep parameters. This is fixed in RRF 3.5.0 and later.
  - Setting incorrect coolstep parameters could result in motor current being reduced too much, which could result in layer shifts. Users should only use the T parameter if they have read the driver datasheet and know what they are doing.
- If any of the S, F, T and R parameters are absent, the previous values for those parameters associated with the specified drivers will continue to be used.
- If all the parameters are absent, the existing settings for the specified drive(s) will be reported.
- See the Trinamic TMC2660 and TMC2130 datasheets for more information about the operation and limitations of motor stall detection.
- See here for more detailed information on <a href="/User_manual/Connecting_hardware/Sensors_stall_detection" class="is-internal-link is-valid-page" target="_blank">Stall Detection and Sensorless Homing</a>.
- In RRF 3.6.0 and later, when stall detect endstops are configured, G1 H1/H3/H4 moves are vetted to ensure that stall detection has been configured and suitable parameters and movement speed have been selected to make stall detection possible; otherwise the move is abandoned and an error message generated.
- M915 configures StallGuard, so it does not apply to an encoder endstop (M574 S5, RRF 3.7.0 and later), nor to a driver running in closed loop or assisted open loop mode, which cannot use StallGuard at all.

## M916: Resume print after power failure

*Supported in firmware 1.20 and later.*

If the last print was not completed and resume information has been saved (either because the print was paused or because of a power failure), then the heater temperatures, tool selection, head position, mix ratio, mesh bed compensation height map etc. are restored from the saved values and printing is resumed.

### Parameters

- none

### Examples

\

``` cblock
M916
```

### Notes

RepRapFirmware also requires macro file **/sys/resurrect-prologue.g** to be present on the SD card before you can use M916. This file is executed after the heater temperatures have been set, but before waiting for them to reach the assigned temperatures. You should put commands in this file to home the printer as best as you can without disturbing the print on the bed. To wait for the heaters to reach operating temperature first, use command M116 at the start of the file.

See this page for more details: <a href="/User_manual/Tuning/Resume" class="is-internal-link is-valid-page" target="_blank">Setting up to resume a print after a power failure or planned power down</a>

Version 1.19 of RepRapFirmware does not support M916, but you can achieve the same effect using command `M98 P"/sys/resurrect.g"`.

## M917: Set motor standstill current reduction

*Supported in firmware 3.01 and later for Duet 3.*

Motor drivers on Duet 3 allow higher motor currents to be used while the motor is moving. This command sets the percentage of the current set by <a href="/User_manual/Reference/Gcodes/M906" class="is-internal-link is-valid-page" target="_blank">M906</a> that is to be used when the motor is stationary but not idle, or moving very slowly.

### Parameters

- **X,Y,Z,E** Percentage of normal current to use when the motor is standing still or moving slowly, default 71 (75 on Duet 3 Mini 5+ and tool boards)

### Order dependency

If this command refers to any axes other than X, Y and Z then it must appear later in config.g than the M584 command that creates those additional axes.

### Examples

\

``` cblock
M917 X70 Y70 Z80 E70:70
```

### Notes

Standstill current reduction is not the same as idle current reduction. The standstill current must be high enough to produce accurate motion at low speeds. The idle current needs only to be high enough to hold the motor position well enough so that when the current is restored to normal, the position is the same as it was before the current was reduced to idle.

When M906 is used to set the motor current to 71% or more of the maximum permitted current, RRF will limit the maximum standstill current percentage so that the standstill current is no more than 71% of the maximum permitted motor current. This is to ensure that a single phase of the driver does not pass more than 71% of the maximum current continuously, which would risk overheating the output MOSFETs of that phase.

Note this is not supported on Duet 2 with TMC2660 or on external drivers.

In RRF 3.7 and later, M917 also applies to drivers on a Duet 3 MB6HC or Duet 3 Mini 5+ running in expansion mode.

For a driver in phase stepping mode, the M917 percentage sets the minimum motor current. See <a href="/User_manual/Tuning/Phase_stepping#motor-current" class="is-internal-link is-valid-page">Phase stepping</a>.

## M918: Configure direct-connect display

This command is used to tell RepRapFirmware about a directly-connected LCD such as a 12864 or compatible display.

### Parameters

- **Pn** Directly-connected display type: P0 = no display, P1 = 128x64 pixel mono graphics display using ST7920 display driver, P2 = 128x64 display using ST7567 display driver (RRF 3.02 and later), P3 = 480x320 TFT display with resistive touch panel using ILI9488 driver (RRF 3.5 and later only, not supported by the firmware builds for Duet boards).
- **En** (optional, defaults to 1) The number of pulses generated by the rotary encoder per detent. Typical values are 2 and 4. Negative values (e.g. -2 and -4) reverse the encoder direction.
- **F** (optional, supported in RRF 2.03 and later) SPI clock frequency in Hz, default 2000000 (i.e. 2MHz). The maximum usable value with short cables is around 4MHz for 12864 displays and 15MHz for TFT displays.
- **C** (optional, supported in RRF 3.2 and later) Display contrast, in range 0 to 100. Only used with ST7567-based displays. ST7920-based displays usually have a contrast potentiometer instead.
- **R** (optional, supported in RRF 3.2 and later) Display resistor ratio, in range 1 to 7. Only used with ST7567-based displays. The default value of 6 is suitable for the Fysetc Mini 12864 display. Some other displays need 3.

### Examples

\

``` cblock
M918 P1 E2
```

### Notes

See <a href="/User_manual/Connecting_hardware/Display_12864" class="is-internal-link is-valid-page">Connecting 12864 or other display</a> for supported Duet boards and usage.

## M929: Start/stop event logging to SD card

When event logging is enabled, important events such as power up, start/finish printing and (if possible) power down will be logged to the SD card. Each log entry is a single line of text, starting with the date and time if available, or the elapsed time since power up if not. If the log file already exists, new log entries will be appended to the existing file.

### Parameters

- **P"filename"** The name of the file to log to. Only used if the S1 parameter is present. A default filename will be used if this parameter is missing.
- **Sn** S1 = start logging, S0 = stop logging (RRF \<= 3.2.0)
- **Sn** S0 = stop logging, S1 = log level WARN, S2 = log level INFO, S3 = log level DEBUG (RRF \>= 3.2.0)

### Examples

\

``` cblock
M929 P"eventlog.txt" S1 ; start logging warnings to file eventlog.txt
M929 S0 ; stop logging
```

### Notes

From RepRapFirmware 3.2.0 and later, more granular logging is available. There are three log levels, and no logging. When logging is enabled, each line in the log will have the log level of that message added after the timestamp.

- WARN: All log messages from previous versions will fall into this log level
- INFO: G10, M117, M291 and M292 invocations will fall into this log level
- DEBUG: all output not listed above will be logged within this log level

**Caution**: do not rename or delete the current log file while logging is enabled!

Also see <a href="/User_manual/Reference/Gcodes/M118" class="is-internal-link is-valid-page" target="_blank">M118</a>.

## M950: Create heater, fan, spindle, LED strip or GPIO/servo pin

*Supported in RepRapFirmware 3.*

M950 is used to create heaters, fans, GPIO ports, spindles (3.3 and later) and LED strips (3.5 and later), and to assign pins to them. Each M950 command assigns a pin or pins to a single device. Every M950 command must have **exactly one** of the H, F, J, P, S, R, D (for Duet 3 MB6HC only) or E (in RRF 3.5 and later) parameters.

If an M950 command has C and/or Q parameters, then the pin allocation and/or frequency will be configured accordingly. Otherwise, the current configuration will be reported.

RRF 3.5 and later

RRF 3.4

RRF 3.3

RRF 3.0

##### Parameters

- **Hnn** Heater number
- **Fnn** Fan number
- **Jnn** Input pin number. In RRF 3.7.0 and later the C parameter may name a virtual input fed by a filament monitor instead of a physical pin. The name is "fmN.switch" or "fmN.motion" where N is the number of the extruder the monitor is configured for (the D parameter of M591): "fm0.switch" follows the filament present indication of the filament monitor of extruder 0, and "fm0.motion" reads active while that monitor has detected filament movement within the last 0.5 seconds. "probeN" follows the triggered state of Z probe N, for example to terminate filament loading moves (see the E parameter of M574) when a load cell probe senses the filament pressing against the nozzle. A leading '!' inverts the state.
- **Pnn** or **Snn** Output/servo pin number. Each P and/or S number needs to be unique, e.g. P1, P2, S3 P4, S5 etc. Servo pins are GpOut pins with a different default PWM frequency.
- **Rnn** Spindle number
- **Dn** (Duet 3 MB6HC only) SD slot number. The only value supported is 1.
- **En** LED strip number
- **C"name"** Pin name(s) and optional inversion status, see <a href="/User_manual/RepRapFirmware/Migration_RRF2_to_RRF3#pin-names" class="is-internal-link is-valid-page" target="_blank">Pin Names</a>. Pin name "nil" frees up the pin. A leading '!' character inverts the input or output. A leading '^' character enables the pullup resistor<sup>1</sup>. The '^' and '!' characters may be placed in either order.
- **Qnn** (optional) PWM frequency in Hz. Valid range: 1-65535, default: 500 for GpOut pins, 250 for fans and heaters. Max value for heaters 1000, to avoid overheating the MOSFETs. For LED strips (supported in RRF 3.5.0 and later only) this is the LED clock frequency.
- **Tn** When creating a heater: temperature sensor number, required (see <a href="/User_manual/Reference/Gcodes/M308" class="is-internal-link is-valid-page">M308</a>). When creating an LED strip (supported in RRF 3.5.0 and later only): LED type (optional): 0 = DotStar, 1 = RGB NeoPixel (default), 2 = RGBW NeoPixel. DotStar LEDs can normally be assigned only to an output intended for them. When creating a spindle, type of spindle control (RRF 3.6.0 and later): T0 (default) = enable/direction inputs, T1 = forward/reverse inputs.
- **Bn** When creating a heater: optional ambient temperature sensor number (supported in RRF 3.7.0 and later). For example, when creating a tool heater that operates in a heated chamber, this would be the chamber temperature sensor.
- **Lbbb** or **Laaa:bbb** (optional, for spindles only) RPM values that are achieved at zero PWM (optional) and at maximum PWM.
- **Kaaa(:bbb\[:ccc\])** (optional, RRF 3.5 and later) For spindles, these are the PWM values (0..1) for spindle control (max \[aaa\] - or - min, max \[aaa:bbb\] - or - min, max, idle \[aaa:bbb:ccc\]).
- **Knn** (optional, RRF 3.5 and later) For fans, number of pulses output by the tacho per revolution of the fan, default: 2. Valid range: 0.5-20, 0.5-200 in RRF 3.6.0 and later.
- **Kn** (optional, RRF 3.5.3 and later) For LEDs, the colour order for DotStar LED strips (and for NeoPixel LED strips in RRF 3.7 and later): 0 (BGR), 1 (BRG), 2 (RGB), 3 (RBG), 4 (GBR), 5 (GRB). The default is 0 for DotStar and 5 for NeoPixel. In RRF 3.6 and earlier, Duet 3 MB6HC and MB6XD boards sent the DotStar colours for K3 and K5 the other way round.
- **Unnn** (optional, RRF 3.5.0 and later, for LED strips only) The maximum number of LEDs in the strip. Default 60. Larger values use more memory.

<sup>1</sup> Check the individual hardware pages, as some IO pins have permanent pullups.

##### Parameters

- **Hnn** Heater number
- **Fnn** Fan number
- **Jnn** Input pin number
- **Pnn** or **Snn** Output/servo pin number. Each P and/or S number needs to be unique, e.g. P1, P2, S3 P4, S5 etc. Servo pins are GpOut pins with a different default PWM frequency.
- **Rnn** Spindle number
- **Dn** (Duet 3 MB6HC only) SD slot number. The only value supported is 1.
- **C"name"** Pin name(s) and optional inversion status, see <a href="/User_manual/RepRapFirmware/Migration_RRF2_to_RRF3#pin-names" class="is-internal-link is-valid-page" target="_blank">Pin Names</a>. Pin name "nil" frees up the pin. A leading '!' character inverts the input or output. A leading '^' character enables the pullup resistor<sup>1</sup>. The '^' and '!' characters may be placed in either order.
- **Qnn** (optional) PWM frequency in Hz. Valid range: 0-65535, default: 500 for GpOut pins, 250 for fans and heaters. Max value for heaters 1000, to avoid overheating the MOSFETs.
- **Tn** When creating a heater: temperature sensor number, required (see <a href="/User_manual/Reference/Gcodes/M308" class="is-internal-link is-valid-page">M308</a>).
- **Lbbb** or **Laaa:bbb** (optional, for spindles only) RPM values that are achieved at zero PWM (optional) and at maximum PWM.

<sup>1</sup> Check the individual hardware pages, as some IO pins have permanent pullups.

##### Parameters

- **Hnn** Heater number
- **Fnn** Fan number
- **Jnn** Input pin number
- **Pnn** or **Snn** Output/servo pin number. Each P and/or S number needs to be unique, e.g. P1, P2, S3 P4, S5 etc. Servo pins are GpOut pins with a different default PWM frequency.
- **Rnn** Spindle number
- **C"name"** Pin name(s) and optional inversion status, see <a href="/User_manual/RepRapFirmware/Migration_RRF2_to_RRF3#pin-names" class="is-internal-link is-valid-page" target="_blank">Pin Names</a>. Pin name "nil" frees up the pin. A leading '!' character inverts the input or output. A leading '^' character enables the pullup resistor<sup>1</sup>. The '^' and '!' characters may be placed in either order.
- **Qnn** (optional) PWM frequency in Hz. Valid range: 0-65535, default: 500 for GpOut pins, 250 for fans and heaters. Max value for heaters 1000, to avoid overheating the MOSFETs.
- **Tn** When creating a heater: temperature sensor number, required (see <a href="/User_manual/Reference/Gcodes/M308" class="is-internal-link is-valid-page">M308</a>).
- **Lbbb** or **Laaa:bbb** (optional, for spindles only) RPM values that are achieved at zero PWM (optional) and at maximum PWM.

<sup>1</sup> Check the individual hardware pages, as some IO pins have permanent pullups.

##### Parameters

- **Hnn** Heater number
- **Fnn** Fan number
- **Jnn** Input pin number (RRF 3.01 and later only)
- **Pnn** or **Snn** Output/servo pin number. Each P and/or S number needs to be unique, e.g. P1, P2, S3 P4, S5 etc. Servo pins are GpOut pins with a different default PWM frequency.
- **C"name"** Pin name(s) and optional inversion status, see <a href="/User_manual/RepRapFirmware/Migration_RRF2_to_RRF3#pin-names" class="is-internal-link is-valid-page" target="_blank">Pin Names</a>. Pin name "nil" frees up the pin. A leading '!' character inverts the input or output. A leading '^' character enables the pullup resistor<sup>1</sup>. The '^' and '!' characters may be placed in either order.
- **Qnn** (optional) PWM frequency in Hz. Valid range: 0-65535, default: 500 for GpOut pins, 250 for fans and heaters. Max value for heaters 1000, to avoid overheating the MOSFETs.
- **Tn** When creating a heater: temperature sensor number, required (see <a href="/User_manual/Reference/Gcodes/M308" class="is-internal-link is-valid-page">M308</a>).

<sup>1</sup> Check the individual hardware pages, as some IO pins have permanent pullups.

### Order dependency

- When M950 is used to create a heater, the M950 command must come later in config.g than the M308 command that creates the sensor referred to in the T parameter
- M950 must come before any commands that refer to the device being created. For example, when M950 is used to create a heater, it must be earlier than the M307 command used to set the heater parameters, and earlier than any M563 commands that create tools that use that heater. When M950 is used to create a fan, it must come earlier than any M106 commands relating to that fan. When M950 is used to create an LED strip, it must come earlier than any M150 commands that use that strip.

### Configuration examples and notes

Heaters

Fans

Inputs

Outputs and servos

Spindles

SD card slot

LED strips

\

``` cblock
M950 H1 C"out1" Q100 T1        ; create heater 1
M950 H2 C"nil"                 ; disable heater 2 and free up the associated pin
M950 H1 C"3.out0+out2" Q100 T1 ; create heater 1 using ports OUT0 and OUT2 on CAN board 3 (RRF 3.4 or later)
```

- **Hnn** Heater number
- **C"name"** Pin name(s) and optional inversion status. Pin name "nil" frees up the pin.
- **Qnn** (optional) PWM frequency in Hz. Valid range: 1-65535, default: 250 for heaters. Max value for heaters 1000, to avoid overheating the MOSFETs.
- **Tn** When creating a heater, temperature sensor number, required (see <a href="/User_manual/Reference/Gcodes/M308" class="is-internal-link is-valid-page">M308</a>).

##### Notes

In RRF 3.4 and later, when using M950 to create a heater, multiple port names can be provided, separated by the '+' sign. The maximum number of ports that may be used depends on the board. **Any CAN address at the start of the port name string applies to all the port names.**

\

``` cblock
M950 F3 C"out2" Q100              ; Fan 3 is connected to out2 pin, PWM at 100Hz
M950 F2 C"!fan2+^exp.pb6"         ; Fan 2 uses the Fan2 output, but we are using a PWM fan so the output needs to be inverted, also we are using PB6 as a tacho input with pullup resistor enabled
M950 F5 C"!out4+out4.tach" Q450   ; Create Fan 5 on the mainboard on OUT4 with a tacho input
M950 F0 C"!1.out3+out3.tach" Q450 ; Create Fan 0 on expansion board 1, output OUT3 with a tacho input
```

- **Fnn** Fan number
- **C"name"** Pin name(s) and optional inversion status. Pin name "nil" frees up the pin. A leading '!' character inverts the input or output. A leading '^' character enables the pullup resistor<sup>1</sup>. The '^' and '!' characters may be placed in either order.
- **Qnn** (optional) PWM frequency in Hz. Valid range: 1-65535, default: 250 for fans.
- **Knn** (optional, RRF 3.5 and later) For fans, number of pulses output by the tacho per revolution of the fan, default: 2. Valid range: 0.5-20, 0.5-200 in RRF 3.6.0 and later.

##### Notes

When using M950 to create a fan, the port name string may be either a single port, or two ports separated by the '+' sign. The second port is used to read the fan tacho. **Any CAN address at the start of the port name string applies to both port names.**

\

``` cblock
M950 J1 C"!io4.in"             ; Input 1 uses io4.in pin, inverted
```

- **Jnn** Input pin number
- **C"name"** Pin name(s) and optional inversion status. Pin name "nil" frees up the pin. A leading '!' character inverts the input or output. A leading '^' character enables the pullup resistor<sup>1</sup>. The '^' and '!' characters may be placed in either order.

\

``` cblock
M950 P0 C"io4.out"             ; create output/servo port 0 attached to io4.out pin (3.3V PWM pin on 6HC/6XD)
```

- **Pnn** or **Snn** Output/servo pin number. Each P and/or S number needs to be unique, e.g. P1, P2, S3 P4, S5 etc. Servo pins are GpOut pins with a different default PWM frequency.
- **C"name"** Pin name(s) and optional inversion status, see <a href="/User_manual/RepRapFirmware/Migration_RRF2_to_RRF3#pin-names" class="is-internal-link is-valid-page" target="_blank">Pin Names</a>. Pin name "nil" frees up the pin. A leading '!' character inverts the input or output. A leading '^' character enables the pullup resistor<sup>1</sup>. The '^' and '!' characters may be placed in either order.
- **Qnn** (optional) PWM frequency in Hz. Valid range: 1-65535, default: 500 for GpOut pins.

Supported in RRF 3.3 and later.

\

``` cblock
M950 R0 C"out3" L12000 ; Spindle 0 uses out3 as RPM pin and has a max RPM of 12000 
```

- **Rnn** Spindle number
- **C"name"** Pin name(s) and optional inversion status. Pin name "nil" frees up the pin. A leading '!' character inverts the input or output. A leading '^' character enables the pullup resistor<sup>1</sup>. The '^' and '!' characters may be placed in either order.
- **Qnn** (optional) PWM frequency in Hz. Valid range: 1-65535.
- **Lbbb** or **Laaa:bbb** (optional) RPM values that are achieved at zero PWM (optional) and at maximum PWM.
- **Kaaa(:bbb\[:ccc\])** (optional, RRF 3.5 and later) PWM values (0..1) for spindle control (max \[aaa\] - or - min, max \[aaa:bbb\] - or - min, max, idle \[aaa:bbb:ccc\])
- **Tn** (RRF 3.6.0 and later) Specifies type of spindle control: T0 (default) = enable/direction inputs, T1 = forward/reverse inputs.

##### Notes

- When using M950 to create a spindle (with default T0 in RRF 3.6.0 and later), use the following format:

  ``` cblock
  M950 R0 C"pwm_pin + on/off_pin + forward/reverse_pin" Qfff Laa:bb
  ```

- When using M950 to create a spindle, with T1 in RRF 3.6.0 and later, use the following format:

  ``` cblock
  M950 R0 C"pwm_pin + forward_pin + reverse_pin" T1 Qfff Laa:bb
  ```

- C can have 1, 2 or 3 pins.
  - The first pin defines a PWM-capable pin to set the spindle speed.
  - If a second pin is defined it is used as spindle on/off.
  - If a third pin is defined it is used as spindle forward/reverse.

- **Qfff** is the PWM frequency as usual

- **Laa:bb** sets the RPM range as "aa" to "bb". "Lbb" just sets the max RPM to "bb". Default RPM values are 60 min 10000 max

- In RRF 3.6.0 and later, sending `M950 R#` where R# is the spindle number, reports on that spindle.

\

``` cblock
M950 D1 C"spi.cs0+spi.cs2"     ; on Duet 3 MB6HC support external SD card using pins spi.cs0 and spi.cs2 for the CS and Card Detect pins respectively (RRF 3.4 and later)
```

##### Notes

Duet 3 MB6HC only, configures the SD slot number. The only value supported is 1. (RRF 3.4 and later)

Supported in RRF 3.5.0 and later.

\

``` cblock
M950 E0 C"led" T2              ; create an RGBW NeoPixel LED strip on the LED port (RRF 3.5 and later)
```

- **En** LED strip number
- **C"name"** Pin name
- **Qnn** (optional) LED clock frequency. Default for NeoPixel LEDs: 3200000Hz in RRF 3.7 and later, 2500000Hz in earlier versions. Default for DotStar LEDs: 1000000Hz.
- **Tn** (optional) LED type: 0 = DotStar, 1 = RGB NeoPixel (default), 2 = RGBW NeoPixel. DotStar LEDs can normally be assigned only to an output intended for them.
- **Kn** (optional, RRF 3.5.3 and later) For LEDs, the colour order for DotStar LED strips (and for NeoPixel LED strips in RRF 3.7 and later): 0 (BGR), 1 (BRG), 2 (RGB), 3 (RBG), 4 (GBR), 5 (GRB). The default is 0 for DotStar and 5 for NeoPixel. In RRF 3.6 and earlier, Duet 3 MB6HC and MB6XD boards sent the DotStar colours for K3 and K5 the other way round.
- **Unnn** (optional) The maximum number of LEDs in the strip. Default 60; larger values use more memory.

##### Notes

- The **Qnn** parameter sets the LED clock frequency. This is 4x the bit rate. Most datasheets for LEDs (at least SK6812 and WS2812B based LEDs) suggest a maximum data rate of 800Kbps, so 800000 \* 4 = 3200000. The default for NeoPixel LEDs is 3200000 in RRF 3.7 and later, and 2500000 in earlier versions.
- The **Unn** parameter defines the maximum number of LEDs in a strip, and the default is 60. It can be increased using the M950 U parameter, subject to\
  (a) available RAM and\
  (b) on the 6HC and 6XD there is an additional limit because the DMA buffer has to be in non-cached memory. For 6HC and 6XD the max LEDs for a strip connected to the dedicated LED port is currently 240 NeoPixel RGBW or 320 RGB. It might reduce in future.
- When configuring an LED strip on a tool board or 1XD (which have very little free RAM), or configuring multiple LED strips, using a lower U parameter (i.e. set U to the number of LEDs) is advised to save RAM.

## M951: Set height following mode parameters

*Supported in RepRapFirmware 3.x. In RRF 3.7 and later, supported on Duet 3 MB6HC and MB6XD only.*

Height following mode allows the Z position of the tool to be controlled by a PID controller using feedback from a sensor. See also M594.

### Parameters

- **Hnn** Sensor number
- **Pnn.n** Proportional factor, in mm per sensor unit
- **Inn.n** Integral factor, in mm per sensor unit per second
- **Dnn.n** Derivative factor, in mm per rate of change of sensor units (change in sensor unit per second)
- **Fnn.n** (optional) Sample and correction frequency (Hz), default 5Hz
- **Znn.n:nn.n** Minimum and maximum permitted Z values

### Notes

If commanding the motors to increase Z causes the sensor value to increase, then all of P, I and D must be positive. If commanding the motors to increase Z causes the sensor value to decrease, then all of P, I and D must be negative.

## M952: Set board CAN address and/or base data rate

Some CAN-connected expansion boards are too small to carry address selection switches. Such boards default to a standard address, which can be changed using this command. This command can also be used to change the CAN bit rate.

### Parameters

- **Bn** Existing CAN address of expansion board to be changed, 1 to 125; or 0 to change the CAN bit rate of the main board (RRF 3.7.0 and earlier only, use M953 in RRF 3.7.1 and later).
- **An** (optional) New CAN address of that board, 1 to 125. Ignored if the B parameter is 0.
- **Sn.n** (optional, default 1000) Requested CAN bit rate in Kbits/second (1K = 1000).
- **T0.n** (optional, default 0.78 in RRF 3.6.2 and later, 0.75 in earlier versions) Fraction of the bit time between the bit start and the sample point. Ignored if the S parameter is not present.
- **J0.n** (optional, default 0.25 in RRF 3.6.1 and earlier, 0.22 in RRF 3.6.2 and 3.6.3, 1 minus the T value in RRF 3.7 and later) Maximum jump time as a fraction of the bit time. Ignored if the S parameter is not present.

### Examples

\

``` cblock
M952 B121 A20  ; change the CAN address of expansion board 121 to 20
M952 B20 S500  ; change the CAN bit rate of expansion board 20 to 500kbps
```

### Notes

This command serves two functions:

1.  To change the address of a CAN-connected expansion board that does not have address switches. The change of CAN address will not take place until the expansion board is restarted.

2.  To change the CAN bit rate, for example if the printer has CAN bus cables that are too long to support the standard data rate. All boards in the system on the same CAN bus must use the same CAN data rate. The default value of 1000 is suitable if the total length of the CAN bus is no greater than 40m. If the bus is longer than this, use 500 (for up to 80m) or 250 (for up to 160m). Values other than 1000, 500 or 250 are not recommended because these are the only standard values supported by the version 3 bootloader and the CANiap32 files (used to update main-as-expansion boards over CAN).

The procedure for changing the data rate is:

- Use M952 to change the data rate on all the expansion boards, one at a time. After changing the data rate on each expansion board, you will no longer be able to communicate with it, and you may need to power it down or disconnect it from the CAN bus to prevent it interfering with subsequent CAN communications.
- Change the data rate of the main board last, with M953 in RRF 3.7.1 and later. Then the main board should be able to communicate with all the expansion boards again.

## M953: Enable CAN, set data rate and optionally enable BRS

*Supported in RRF 3.7.0 and later*

This command sets the CAN timing on the main board. It can also enable Bit Rate Switching (BRS), and sets the data phase bit rate when BRS is enabled. On the Duet 3 MB6HC and MB6XD it also enables the second CAN bus CAN0 (RRF 3.7.1 and later).

### Parameters

- **In** (optional, RRF 3.7.1 and later) CAN bus to configure, numbered as printed on the board. The default is the main CAN bus CAN1. I0 selects the second CAN bus CAN0, which only the Duet 3 MB6HC and MB6XD have.
- **Cn** (optional, I0 only, RRF 3.7.1 and later) Mode of CAN0: C0 disables it (default), C1 makes it a second CAN-FD bus for expansion and tool boards, C2 makes it a classic CAN bus, which is needed to talk to ODrive motor controllers on a Hangprinter.
- **Sn.n** Requested arbitration phase bit rate in Kbits/second, default 1000, or 250 for CAN0 in classic mode. Other supported values are 500 and 250.
- **Rn** (optional, Duet 3 MB6HC and MB6XD only) Bit rate multiplier for the data phase. Supported values are 1, 2, 3, 4, 6 and 8. R1 disables BRS. Include R in every M953 command. Each CAN bus has its own setting, and R is not supported on CAN0 in classic mode.
- **T0.n** (optional) Fraction of the data bit time between the bit start and the sample point for the arbitration phase
- **J0.n** (optional) Maximum jump time as a fraction of the data bit time for the arbitration phase
- **U0.n** (optional, Duet 3 MB6HC and MB6XD only, used only when R is present) Fraction of the data bit time between the bit start and the sample point for the data phase
- **K0.n** (optional, Duet 3 MB6HC and MB6XD only, used only when R is present) Maximum jump time as a fraction of the data bit time for the data phase

### Examples

\

``` cblock
M953 S1000 R4     ; use standard 1Mbps arbitration bit rate and x4 data phase multiplier (4Mbps)
M953 I0 C1        ; enable CAN0 as a second CAN-FD bus for expansion boards
M953 I0 C2        ; enable CAN0 as a classic CAN bus at 250kbps, e.g. for ODrives
```

### Notes

The optional **T**, **J**, **U** and **K** parameters are not normally used.

M953 with no parameters reports the mode and timing of every CAN bus. M953 I0 reports CAN0 only.

On the Duet 3 MB6HC and MB6XD, CAN1 is the main RJ11 CAN connector and CAN0 is the 2-pin AUX_CAN connector. Some board revisions also carry CAN0 on pins 2 and 5 of the RJ11 connector, see the hardware overview of the board. CAN0 stays disabled until M953 I0 C1 or C2 enables it, and timing parameters for a disabled CAN0 are rejected.

Expansion boards can be connected to either CAN bus, but each CAN address must be used only once across both buses. The main board learns the bus of each board from its announcement, and the object model reports it in boards\[\].interface. When both buses are in CAN-FD mode, a command for a board that has not been heard on either bus yet waits up to 1 second for it and then fails with "Board n has not been heard on any CAN bus". Messages from a board on a different bus from the one its address was first heard on are ignored, with a warning at most every 10 seconds once config.g has finished. If a board is moved to the other bus, or two boards with the same address are connected to different buses, correct the wiring or the addresses and restart the main board. Firmware update requests are answered on the bus they arrive on, because the bootloaders of some boards use a different CAN address from their firmware.

When M953 changes the settings of a CAN-FD bus, it makes the expansion boards on that bus restart if they have been running for more than 5 seconds or have already been configured. Put M953 near the start of config.g, before any command that refers to an expansion board.

For further information see <a href="/en/User_manual/Machine_configuration/CAN_connection#enabling-bit-rate-switching" class="is-internal-link is-valid-page">Enabling bit rate switching</a>

## M954: Configure as CAN expansion board and enable CAN

*Supported in RRF 3.4 and later on Duet 3 boards*

This command is used to reconfigure the board it is executed on as a CAN-connected expansion board. It would typically be the only command in the config.g file.

In RRF 3.6 and earlier, when it is executed the board changes its CAN address to the one specified in the A parameter, stops sending CAN time sync messages, and responds to requests received via CAN just like a regular expansion board.

In RRF 3.7 and later, when it is executed the board changes its CAN address to the one specified in the A parameter and listens for time sync messages. When it sees time sync messages it sets its fast data rate and responds to requests received via CAN.

### Parameters

- **Ann** CAN address to use (required)

### Notes

After this command is executed, for diagnostic purposes a few GCode commands can still be sent to the USB port for local execution, for example <a href="/User_manual/Reference/Gcodes/M111" class="is-internal-link is-valid-page" target="_blank">M111</a> and <a href="/User_manual/Reference/Gcodes/M122" class="is-internal-link is-valid-page" target="_blank">M122</a>.

## M955: Configure Accelerometer

*Supported in RRF 3.4 and later (limited support in 3.3)*

This command configures an accelerometer.

RRF 3.7 and later

RRF 3.6 and earlier

*RRF 3.7.0 and later*

##### Parameters

- **Pnn** Accelerometer number, 0 to 9 (required)
- **C"ccc.aaa+bbb"** or **C"ccc.i2c.lis"** CAN address, and pins to use for CS and INT (in that order) when connecting the accelerometer via SPI (required), or CAN address and I2C info for tool board accelerometers.
- **Inn** Accelerometer orientation
- **Snnn** Sample rate (Hz)
- **Rnn** Resolution (bits), typically 8, 10 or 12
- **Q**nnn (RRF 3.3 and later) SPI clock frequency (optional, default 2000000 i.e. 2MHz)

##### Examples

\

``` cblock
M955 P0 C"spi.cs1+spi.cs0" I10 ; configure accelerometer on mainboard using SPI pins and specify orientation 
M955 P0 C"3.spi.cs1+spi.cs0" I10 ; configure accelerometer on expansion board 3 using SPI pins and specify orientation 
M955 P0 C"120.i2c.lis" I10  ; configure accelerometer 0 as I2C-connected accelerometer on SZP (CAN address 120) with orientation 10 and default resolution
M955 P1 C"121.i2c.lis" I10  ; configure accelerometer 1 as the accelerometer on the tool board with CAN address 121
```

##### Notes

- The **P** parameter is the logical accelerometer number (0 to 9) and does not include a board address. Each board can have only one accelerometer, so an attempt to configure a second accelerometer number on a board that is already in use is rejected.
- The **C** parameter is mandatory in M955 and includes the board CAN address if it is not the main board.
- Use **C"nil"** to remove the accelerometer with the given number.
- For a built-in accelerometer on a tool board, use "120.i2c.lis" (120 is the board CAN address here). For an accelerometer connected to SAMMYC21 via I2C, use "120.i2c.lis3dh".
- SPI-connected accelerometers are now tested and working on the 3HC and 1HCL.

##### Parameters

- **Pnn** or **Pbb.nn** Accelerometer to use (required)
- **Inn** Accelerometer orientation
- **Snnn** Sample rate (Hz)
- **Rnn** Resolution (bits), typically 8, 10 or 12
- **C"aaa+bbb"** Pins to use for CS and INT (in that order) when connecting the accelerometer via SPI
- **Q**nnn (RRF 3.3 and later) SPI clock frequency (optional, default 2000000 i.e. 2MHz)

###### Examples

\

``` cblock
M955 P0 C"spi.cs1+spi.cs0" I10 ; configure accelerometer on mainboard using SPI pins and specify orientation 
M955 P121.0 I10                ; configure accelerometer on tool board with CAN address 121 and specify orientation 
```

##### Notes

- The **P** parameter selects which accelerometer to use and is mandatory. To use an accelerometer on a CAN-connected expansion board, use the form **P***board-address*.*device-number* for example **P22.0**. Use **P0** for an accelerometer connected locally (i.e. on the mainboard) via SPI.
- The **C** parameter is needed only when the accelerometer is connected to a mainboard, and defines the pins used for the CS and INT signals. It is not needed when using a tool board with an integrated accelerometer.

### Notes

- If none of the other parameters are provided, the current configuration of the specified accelerometer is reported. Otherwise the configuration of that accelerometer is adjusted according to the I, S, and R parameters. These configuration settings persist until they are changed. In RRF 3.7 and later, the I, S and R parameters are applied only when the C parameter is also present; M955 without the C parameter only reports the configuration.
- The **I** (orientation) parameter tells the firmware which of the 24 possible orientations the accelerometer chip is in relative to the printer axes. It is expressed as a 2-digit number. The first digit specifies which machine direction the Z axis of the accelerometer chip (usually the top face of the chip) faces, as follows: 0 = +X, 1 = +Y, 2 = +Z, 4 = -X, 5 = -Y, 6 = -Z. The second digit expresses which direction the X axis of the accelerometer chip faces, using the same code. If the accelerometer chip axes line up with the machine axis, the orientation is 20. This is the default orientation if no orientation has been specified.
- The **S** and **R** parameters control how the accelerometer is programmed. If S is provided but R is missing, a default resolution is used. The sensor resolution will be adjusted to be no greater than the value of the R parameter (or the minimum supported resolution if greater), then the sensor sampling rate will be adjusted to a value supported at that resolution that is close to the S parameter. The actual rate and resolution selected can be found by using M955 with just the P parameter. In RRF 3.7 and later they are also reported in the object model fields `sensors.accelerometers[].samplingRate` and `sensors.accelerometers[].resolution`.
- For more information on connecting accelerometers, see the <a href="/User_manual/Connecting_hardware/Sensors_Accelerometer" class="is-internal-link is-valid-page">Connecting an accelerometer</a> wiki page.

## M956: Collect accelerometer data and write to file

*Supported in RRF 3.4 and later (limited support in 3.3)*

This command causes the specified number of accelerometer samples to be collected and saved to a .csv file.

RRF 3.7 and later

RRF 3.6 and earlier

*RRF 3.7.0 and later*

##### Parameters

- **Pnn** Accelerometer number as configured by M955 (required)
- **Snnn** Number of samples to collect (required)
- **X** and/or **Y** and/or **Z** (optional) Machine axes to collect data for. If no axes are specified, or if the accelerometer type is LIS2DW (supported in RRF 3.5.0 and later) then data is collected for all three axes.
- **An** (required) 0 = activate immediately (future versions of RRF will implement: 1 = activate just before the start of the next move, 2 = activate just before the start of the deceleration segment of the next move)
- **F"filename.csv"** Name of the file to save the data in (optional, supported by RRF 3.4 and later). The default folder is `0:/sys/accelerometer`. If not specified then the filename will be composed from the current date/time.

###### Examples

\

``` cblock
M956 P0 A0 S2000  ; collect 2000 samples from accelerometer 0 immediately
```

##### Notes

- In RRF 3.7, the **P** parameter is the logical accelerometer number configured by M955 and does not include a board address. Only one accelerometer can collect data at a time.
- For more information on connecting accelerometers, see the <a href="/User_manual/Connecting_hardware/Sensors_Accelerometer" class="is-internal-link is-valid-page">Connecting an accelerometer</a> wiki page.

##### Parameters

- **Pnn** or **Pbb.nn** Accelerometer to use (required)
- **Snnn** Number of samples to collect (required)
- **X** and/or **Y** and/or **Z** (optional) Machine axes to collect data for. If no axes are specified, or if the accelerometer type is LIS2DW (supported in RRF 3.5.0 and later) then data is collected for all three axes.
- **An** (required) 0 = activate immediately
- **F"filename.csv"** Name of the file to save the data in (optional, supported by RRF 3.4 and later). The default folder is `0:/sys/accelerometer`. If not specified then the filename will be composed from the current date/time.

##### Notes

- The **P** parameter selects which accelerometer to use and is mandatory.
- To use an accelerometer on a CAN-connected expansion board, use the form **P***board-address*.*device-number* for example **P22.0**.
- For more information on connecting accelerometers, see the <a href="/User_manual/Connecting_hardware/Sensors_Accelerometer" class="is-internal-link is-valid-page">Connecting an accelerometer</a> wiki page.

## M957: Raise event

*Supported in RepRapFirmware 3.4 and later for raising events*

This command is used to raise an event or trigger internally as if the event had actually occurred, and execute any related handler macro for that event or trigger. Its main use is to test event handler and trigger macros.

### Parameters

- **E"type"** Event type name
- **Dnn** Device number to which the event relates
- **Bnn** (optional) CAN address of the board that the event should appear to originate from
- **Pnn** (optional) Additional data about the event (unsigned integer)
- **S"text"** (optional) Short text string to be appended to the event message

### Examples

\

``` cblock
M957 E"heater_fault" D1 B2
```

Raise a heater fault from expansion board at CAN address 2 on heater 1.

### Notes

- **E** parameter: the event type names are firmware-dependent. In RepRapFirmware they include: heater-fault, driver-error, filament-error, driver-warning, driver-stall, expansion-timeout, expansion-reconnect, and in RRF 3.7 and later board-temperature-warning and board-over-temperature. However, in RRF 3.4.0 it is necessary to use underscore "\_" in place of dash "-" when using these event names in M957. Later versions allow the dash character to be used instead but still allow underscore for backwards compatibility.
- **D** parameter: the meaning of the device number depends on the event type. For a driver error it is the driver number. For a heater fault it is the heater number. For a filament error it is the extruder number.
- **P** parameter: (non-negative integer) additional information about the event, e.g. the subtype of a heater fault or a filament error. The meaning of the optional additional parameters also depends on the event type. For example, for a driver error it is the driver status.
- **S** parameter: the full text string describing the fault (the same string that is written to the log file, if the event is logged). This is intended to be suitable to show to the user.
- For more information, see the <a href="/User_manual/RepRapFirmware/Events" class="is-internal-link is-valid-page">Events</a> wiki page.

## M959: Configure CAN expansion board behaviour

*Supported in RepRapFirmware 3.7 and later*

This command configures how the connection between the main board and a CAN-FD expansion board is supervised. The main board flags an expansion board as timed out (raising an `expansion-timeout` event) when it has received no status report from it for half the connection timeout. The expansion board switches all of its heaters off when it had time sync with the main board and then received no time sync messages for the full connection timeout, so that heaters do not stay on unsupervised if the CAN connection fails. When the connection is restored, the expansion board announces itself again and the main board raises an `expansion-reconnect` event.

### Parameters

- **Bnn** CAN address of the expansion board to configure (1..126)
- **Tnn** (optional) Connection timeout in seconds, minimum 3, default 10

### Examples

\

``` cblock
M959 B121 T30 ; set the connection timeout of the board at CAN address 121 to 30 seconds
M959 B121     ; report the connection timeout of the board at CAN address 121
M959          ; report the connection timeouts of all expansion boards
```

### Notes

- The current timeout of each expansion board is available in the object model as `boards[].timeout`.
- If T is given, the value is stored on the main board and sent to the expansion board. Like other configuration, the expansion board reverts to the default when it is reset, so M959 normally belongs in config.g.
- The expansion board only switches its heaters off if it had established time sync and then lost it. A board that starts up without a main board present does not time out.
- Heater setpoints are not restored automatically when the board reconnects; the expansion-reconnect event macro can be used to do that. Its P parameter is 0 if the board announced itself after a reset, 1 if it reconnected with its configuration intact, or 3 if it reconnected with its configuration intact but switched its heaters off while disconnected. For more information, see the <a href="/User_manual/RepRapFirmware/Events" class="is-internal-link is-valid-page">Events</a> wiki page.

## M970: Enable/disable phase stepping

*Supported in RepRapFirmware 3.6 and later on Duet 3 MB6HC main board drivers.\
Support for CAN-connected drivers in 3.7.0 and later*

Motor drivers on the Duet 3 MB6HC main board and, in RRF 3.7.0 and later, on some CAN-connected boards allow direct control of the motor phases. This command sets the motion controller to use phase stepping instead of step and direction. See <a href="/User_manual/Tuning/Phase_stepping" class="is-internal-link is-valid-page">Phase stepping</a> for the supported boards and how to configure phase stepping.

### Parameters

- **X,Y,Z,E** 0 or 1 to disable/enable phase stepping for that axis.

### Order dependency

This command must appear after any M584 command that refers to the same axis. In RRF 3.7.0 and later, an M584 command that changes the drivers of an axis returns that axis to step and direction mode.

### Examples

\

``` cblock
M970 X1 Y0 Z0 E1:0
```

Enable phase stepping for `X` and `E0`, enable step and direction for `Y`, `Z`, and `E1`.

### Notes

- Phase stepping can be enabled/disabled for each axis/extruder individually.
- In phase stepping, the motor current is scaled based on the current speed and acceleration, using the constants set by <a href="/User_manual/Reference/Gcodes/M970_1" class="is-internal-link is-valid-page" target="_blank">M970.1</a> and <a href="/User_manual/Reference/Gcodes/M970_2" class="is-internal-link is-valid-page" target="_blank">M970.2</a>. The current will not exceed the value set by <a href="/User_manual/Reference/Gcodes/M906" class="is-internal-link is-valid-page" target="_blank">M906</a>. See <a href="/User_manual/Tuning/Phase_stepping#motor-current" class="is-internal-link is-valid-page">Phase stepping</a>.
- The standstill current factor set by <a href="/User_manual/Reference/Gcodes/M917" class="is-internal-link is-valid-page" target="_blank">M917</a> is also used to scale the motor current. The scaled current will be a minimum of the current \* standstill current factor.
- Stall detect is not supported while phase stepping is enabled. See <a href="/User_manual/Tuning/Phase_stepping#stall-detection" class="is-internal-link is-valid-page">Phase stepping</a> for how to home an axis with stall detection.
- M970 with no parameters reports the step mode of every axis and extruder, for example "Axis step mode - X:1, Y:0, Z:0, E:0".
- Phase stepping is supported on Duet 3 MB6HC main board drivers and, in RRF 3.7.0 and later over CAN, on Duet 3 Expansion 3HC drivers and on Duet 3 MB6HC boards running in expansion mode. In RRF 3.7.0 and later, main boards that do not support phase stepping on their own drivers (Duet 3 Mini 5+ and MB6XD) implement M970 to configure phase stepping on the drivers of attached expansion boards. In RRF 3.6 these boards and Duet 2 do not implement M970.
- The Duet 3 Expansion 1HCL, M23CL and INDX tool board are closed loop boards. In RRF 3.7.0 and later they support phase stepping when the driver is in open loop mode. They reject M970 for a driver in closed loop or assisted open loop mode. Their drivers can also be linearised with the sine table correction of <a href="/User_manual/Reference/Gcodes/M569_2" class="is-internal-link is-valid-page" target="_blank">M569.2</a>.
- An axis or extruder must be driven either entirely by local drivers or entirely by CAN-connected drivers. Enabling phase stepping on a mixed axis is rejected with "Phase stepping is not supported on axes with both local and remote drivers".

## M970.1: Configure phase stepping velocity constant

*Supported in RepRapFirmware 3.6 and later. Support for CAN-connected drivers in 3.7.0 and later*

Configure the velocity constant used to scale the motor current in phase stepping.

### Parameters

- **X,Y,Z,E** Velocity constant, default 1000.0

### Examples

\

``` cblock
M970.1 X1000.0 Y2000.0 Z1000.0 E1000.0:1000.0
```

### Notes

- The constant is applied to all drivers of that axis, local and CAN-connected alike.
- The velocity term of the current calculation is proportional to Kv. With the default value, the speed alone gives full current at 1920 full steps per second. A higher value gives full current at a lower speed. See <a href="/User_manual/Tuning/Phase_stepping#motor-current" class="is-internal-link is-valid-page">Phase stepping</a>.
- M970.1 with no parameters reports the values, for example "Axis phase step Kv - X:1000.000000, Y:1000.000000, Z:1000.000000, E:1000.000000".

## M970.2: Configure phase stepping acceleration constant

*Supported in RepRapFirmware 3.6 and later. Support for CAN-connected drivers in 3.7.0 and later*

Configure the acceleration constant used to scale the motor current in phase stepping.

### Parameters

- **X,Y,Z,E** Acceleration constant, default 50000.0

### Examples

\

``` cblock
M970.2 X50000.0 Y50000.0 Z50000.0 E50000.0:50000.0
```

### Notes

- The constant is applied to all drivers of that axis, local and CAN-connected alike.
- The acceleration term of the current calculation is proportional to Ka. With the default value, the acceleration alone gives full current at 288000 full steps per second². A higher value gives full current at a lower acceleration. See <a href="/User_manual/Tuning/Phase_stepping#motor-current" class="is-internal-link is-valid-page">Phase stepping</a>.
- M970.2 with no parameters reports the values, for example "Axis phase step Ka - X:50000.000000, Y:50000.000000, Z:50000.000000, E:50000.000000".

## M970.3: Configure phase stepping waveform correction

*Supported in RepRapFirmware 3.7.0 and later*

Applies a sinusoidal correction to the commanded electrical angle of a motor, to compensate for motor and driver non-linearity. The correction takes effect while that axis is in phase stepping mode, see <a href="/User_manual/Reference/Gcodes/M970" class="is-internal-link is-valid-page" target="_blank">M970</a> and <a href="/User_manual/Tuning/Phase_stepping#waveform-correction" class="is-internal-link is-valid-page">Phase stepping</a>.

### Parameters

- **Pnnn** Driver number
- **Snn** Harmonic of the electrical cycle to correct, 1 to 16
- **Jnnn** Correction magnitude in degrees, 0 to 90. J0 removes the correction for that harmonic
- **Onnn** Correction phase in degrees, 0 to 360 (default 0)

### Examples

\

``` cblock
M970.3 P0.0 S2 J1.5 O200
M970.3 P0.0
```

### Notes

- Up to 4 harmonics can be corrected per driver.
- M970.3 with only the P parameter reports the corrections in force, for example "Driver 0 waveform correction: S2 J1.500 O200.0", or "none" if the driver has none.
- Corrections are not saved over a reset, so they belong in config.g.
- Supported on Duet 3 MB6HC main board drivers and on CAN-connected Duet 3 Expansion 3HC, Duet 3 Expansion 1HCL, M23CL and INDX tool board drivers, and on Duet 3 MB6HC boards running in expansion mode. Drivers that cannot phase step reject the command. On the Duet 3 Expansion 1HCL, M23CL and INDX tool board the correction also takes effect in closed loop and assisted open loop modes, except while tuning or calibrating.
- The command waits for motion to stop before changing a correction.
- For a motor in step/dir mode the equivalent is <a href="/User_manual/Reference/Gcodes/M569_2" class="is-internal-link is-valid-page" target="_blank">M569.2</a>, which corrects the driver's sine table instead and is more restricted.

## M997: Perform in-application firmware update

This command triggers a firmware update if the necessary files are present on the SD card.

### Parameters

- **Snnn** Firmware module number(s), default 0
- **Bnnn** CAN address of the board to be updated (RRF 3.0 and later, Duet 3 only)
- **P"filename"** Filename of firmware binary to use (RRF 3.3 and later), not available in conjunction with S3
- **F\[feed\]** Set package feed for DSF packages (RRF 3.5 and later, SBC only)
- **V\[version\]** Install a specific DSF/RRF combination (RRF 3.5 and later, SBC only)

### Examples

\

``` cblock
M997                                 ; update firmware on mainboard (S0 is the default)
M997 B121                            ; update firmware on CAN-connected expansion/tool board at CAN address 121
M997 S1                              ; update firmware on WiFi module (standalone only)
M997 S1 P"0:/sys/DuetWiFiServer.bin" ; update firmware on WiFi module with specific file (standalone only)
M997 S0:1                            ; update firmware modules 0 and 1 (mainboard and WiFi module, standalone only)
M997 S2                              ; update DSF (SBC mode only)
M997 S2 F"unstable"                  ; Set package feed for DSF packages (SBC mode only)
M997 S2 F"stable-3.5"                ; Set package feed and version for DSF packages (SBC mode only)
M997 S2 V"3.6.3"                     ; Install a specific DSF/RRF combination (SBC mode only)
M997 S3 B121                         ; update bootloader on CAN-connected expansion/tool board at CAN address 121
M997 S4                              ; update firmware on connected PanelDue
```

### Notes

- **S** parameter: in RepRapFirmware on the Duet series, the S parameter selects the firmware module; the module numbers are as follows:
  - **0** - main firmware, specific for Duet board. Needs the appropriate IAP (In-App Programmer, specific to the Duet board) binary present on the SD card to be able to install the firmware. See <a href="/User_manual/RepRapFirmware/Updating_firmware" class="is-internal-link is-valid-page" target="_blank">Installing and Updating Firmware</a> for full details. RRF 3.7 cannot use the IAP files from earlier versions, so upload the IAP files supplied with RRF 3.7 to the SD card.
  - **1** - WiFi module firmware, filename DuetWiFiServer.bin or DuetWiFiModule_32S3.bin depending on the board (WiFi-equipped Duets only). DuetWiFiModule_32S3.bin is used on the Duet 3 MB6HC and, in RRF 3.7 and later, on the Duet 3 Mini WiFi version 1.04 and later.
  - **2** - update DSF packages in SBC mode (RRF 3.5 or later)
  - **3** - update the bootloader on the CAN-connected Duet 3 expansion board specified by the B parameter (see <a href="/User_manual/RepRapFirmware/Updating_bootloader" class="is-internal-link is-valid-page" target="_blank">Updating the bootloader on Duet 3 expansion and tool boards</a>)
  - **4** - update PanelDue firmware (RRF 3.2 and later; see <a href="/User_manual/RepRapFirmware/Updating_PanelDue" class="is-internal-link is-valid-page" target="_blank">PanelDue firmware update instructions</a>).
- **B** parameter: On Duet 3 only this command takes an optional B (board number) parameter which is the CAN address of the board to be updated, default 0 (i.e. main board).
- **P** parameter (RRF 3.3 and later): The optional P parameter can be used to provide the filename of the file to be used for updating a module. This can either be just a filename, in which case directories.firmware (0:/firmware) is prepended to it, or an absolute path to the file to be used. The P parameter cannot be used with multiple modules, e.g. S1:4. The P parameter is ignored when S3 is used (bootloader update).
- **F** and **V** parameters: In SBC mode from RRF 3.5 and later, `M997 S2` can be used to install the latest DSF and security-related packages on DuetPi (via `apt update`/`unattended-upgrade`). It also supports two optional arguments:
  - F"\[feed\]" - Set package feed for DSF packages where `<feed>` can be `stable` (default), `unstable`, `stable-x.y`, or `unstable-x.y` where x.y corresponds to a version, e.g. 3.4 or 3.5.
  - V"\[version\]" - Install a specific DSF/RRF combination (must not be used together with `M997 F`). Example: `M997 S2 V"3.6.3"`
- With all firmware versions up to RRF v3.2.2, all firmware update files are stored in the ‘0:/sys/’ directory. From RRF v3.3, to avoid too many files in this folder, all firmware update files are stored in the ‘0:/firmware/’ directory.
- In RRF 3.6 and earlier, `M997 S3` without a B parameter was used to put the WiFi module into bootloader mode, so that firmware can be uploaded directly via its serial port. RRF 3.7 and later do not support this.

### See also

- <a href="/User_manual/RepRapFirmware/Updating_firmware" class="is-internal-link is-valid-page" target="_blank">Installing and Updating Firmware</a>
- <a href="/User_manual/RepRapFirmware/Updating_PanelDue" class="is-internal-link is-valid-page" target="_blank">PanelDue firmware update instructions</a>
- <a href="/User_manual/RepRapFirmware/Updating_bootloader" class="is-internal-link is-valid-page" target="_blank">Updating the bootloader on Duet 3 expansion and tool boards</a>

## M998: Request resend of line

### Parameters

- **Pnnn** Line number

### Examples

\

``` cblock
M998 P34
```

Request a resend of line 34.

### Notes

In some implementations the input-handling code overwrites the incoming GCode with this when it detects, for example, a checksum error. Then it leaves it up to the GCode interpreter to request the resend.

## M999: Restart

Restarts the firmware using a software reset.

### Parameters

- *This command can be used without any additional parameters.*
- **Bnnn** Optional CAN address of the board to restart (defaults to 0)
- **P"ERASE"** (optional) Put the board into firmware upload mode, see Notes

### Examples

\

``` cblock
M999
```

### Notes

- The **P** parameter can also put the board into firmware upload mode (as if the Erase button had been pressed) if parameter `P"ERASE"` is present.
- In SBC mode, from DSF v3.3 the **B** parameter may be set to -1 to reboot the attached SBC (DuetPi + SBC). DSF v3.5 also supports `P"OFF"` to shut down the SBC. Requires the DuetPi Management Plugin to be enabled. See <a href="/User_manual/Machine_configuration/SBC_setup#h-8-useful-commands" class="is-internal-link is-valid-page">SBC Setup - Useful commands</a>.

# T-commands

## T: Select Tool

### Parameters

- **nnn**: Tool number to select. A negative number deselects all tools.
- **R1**: Select the tool that was active when the print was last paused (RRF 1.20 and later). R0 to R5 select the tool saved in that restore point (see <a href="/User_manual/Reference/Gcodes/G60" class="is-internal-link is-valid-page">G60</a>).
- **Pnnn**: Bitmap of all the macros to be run (RRF 1.19 or later)
- **Tnn**: (RRF 3.4 and later) Alternative way to specify the tool number, which allows use of an expression to calculate the tool number

### Examples

\

``` cblock
T0                          ; select tool 0
T1 P0                       ; select tool 1 but don't run any tool change macro files
T-1 P0                      ; deselect all tools but don't run any tool change macro files
T R1                        ; select the tool that was active last time the print was paused
T                           ; report the current tool number
T T{state.currentTool + 1}  ; select the tool whose number is one higher than the current tool
```

### Description

If T*n* is used to select tool *n* but that tool is already active, the command does nothing. Otherwise, the sequence followed is:

**Note:** Prior to RRF 3.3, when changing tools, tool change macro files are not run unless all axes have been homed. In RRF 3.3 and later, tool change macro files are run ***regardless of whether axes have been homed or not***. You can use conditional GCode to choose which commands are executed if axes have been homed/not homed.

1.  If the new tool number is not the same as the old tool number, including if either old or new tool number is -1 (i.e. no tool), the current coordinates are saved to memory slot 2 automatically (see <a href="/User_manual/Reference/Gcodes/G60" class="is-internal-link is-valid-page">G60</a>).
2.  Run macro tfree#.g where \# is the number of the old tool.
3.  If a tool is already selected, deselect it and set its heaters to their standby temperatures (as defined by the R parameter in the most recent G10/M568 command for that tool)
4.  Run macro tpre#.g where \# is the number of the new tool
5.  Set the new tool to its operating temperatures specified by the S parameter in the most recent G10/M568 command for that tool
6.  Run macro tpost#.g where \# is the number of the new tool. Typically this file would contain at least an M116 command to wait for its temperatures to stabilise.
7.  Apply any X, Y, Z offset for the new tool specified by G10
8.  Use the new tool.

### Notes

- Selecting a non-existent tool (49, say) just does Steps 1-2 above, and also removes any X/Y/Z offset applied for the old tool. That is to say it leaves the previous tool in its standby state. You can, of course, use the G10/M568 command beforehand to set that standby temperature to anything you like.
- After a reset, tools will not start heating until they are selected. You can either put them all at their standby temperature by selecting them in turn, or leave them off so they only come on if/when you first use them. The M0, M1 and M112 commands turn them all off. You can, of course, turn them all off with the M1 command, then turn some back on again. Don't forget also to turn on the heated bed (if any) if you use that trick.
- Tool numbering starts at 0 by default. However, M563 allows the user to specify tool numbers, so with them you can have tools 17, 29 and 48 if you want. Negative numbers are not allowed. The highest tool number that can be defined from RRF3 onwards is 49.
- From RRF 3.3 both selecting as well as deselecting with a configured spindle will stop the spindle assigned to these tools. This is in accordance with the NIST GCode standard that says "after a tool change is complete the spindle is stopped".
- Under special circumstances, the execution of tool macro files may not be desired. RepRapFirmware 1.19 or later supports an optional **P** parameter to specify which macros shall be run. If it is absent then all of the macros above will be run. P0 runs no macros. To run specific macros, you can pass a bitmap of all the macros to be executed. The bitmap of this value consists of tfree=1, tpre=2 and tpost=4, e.g. P5 runs tfree and tpost.
- You may wish to include a move to a parking position within the tfreeN.g GCode macro in order to allow the new extruder to reach temperature while not in contact with the print.
- Tool offsets are applied whenever there is a current tool. So they are applied in tfree.g (for the outgoing tool) and in tpost.g (for the incoming tool), but not in tpre.g (because no tool is current at that point).

For more information and example usage of tool change macros, see: <a href="/User_manual/Tuning/Tool_changing" class="is-internal-link is-valid-page">Multiple tools and tool change macros</a>

# GCode Background Information

Codes for print head movements follow the <a href="http://www.nist.gov/manuscript-publication-search.cfm?pub_id=823374" class="is-external-link" target="_blank" rel="noreferrer">NIST GCode Interpreter Version 3 standard</a>, so RepRapFirmware should be usable for CNC milling and similar applications but be aware of the <a href="/User_manual/Reference/Gcodes_not_implemented" class="is-internal-link is-valid-page" target="_blank">GCodes not implemented</a>. See also on <a href="https://en.wikipedia.org/wiki/G-code" class="is-external-link" target="_blank" rel="noreferrer">Wikipedia</a>. For more information and background, along with the master list of all RepRap GCodes, check the <a href="http://reprap.org/wiki/G-code" class="is-external-link" target="_blank" rel="noreferrer">RepRap GCode page</a>.

For the technically minded, GCode line endings are Unix Line Endings (**\n**), but Windows Line Endings (**\r\n**) are also accepted, so you should not need to worry about converting between the two. However, it is best practice to use Unix Line Endings where possible.

## Replies from the RepRap machine to the host computer

This section describes the general RepRap host protocol. RepRapFirmware does not send "start", "!!" or "// action:" lines, and it sends "rs" only in reply to <a href="/User_manual/Reference/Gcodes/M998" class="is-internal-link is-valid-page" target="_blank">M998</a>.

All communication is in printable ASCII characters. Messages sent back to the host computer are terminated by a newline and look like this:

**xx \[line number to resend\] \[T:93.2 B:22.9\] \[C: X:9.2 Y:125.4 Z:3.7 E:1902.5\] \[Some debugging or other information may be here\]**

**xx** can be one of **ok**, **rs** or **!!**

**ok** means that no error has been detected.\
**rs** means resend, and is followed by the line number to resend.\
**!!** means that a hardware fault has been detected. The RepRap machine will shut down immediately after it has sent this message.

The **T:** and **B:** values are the temperature of the currently-selected extruder and the bed respectively, and are only sent in response to M105. If such temperatures don't exist (for example for an extruder that works at room temperature and doesn't have a sensor) then a value below absolute zero (-273<sup>o</sup>C) is returned.

**C:** means that coordinates follow. Those are the **X: Y:** etc. values. These are only sent in response to M114 and M117.

The RepRap machine may also send lines that look like this:

**// This is some debugging or other information on a line on its own. It may be sent at any time.**

Such lines will always be preceded by **//**.

On the latest version of Pronterface and OctoPrint (1.2.0+) a special comment of the form:

**// action:command**

is allowed to be sent from the firmware. The command can currently be **pause**, **resume** or **disconnect** which will execute those commands on the host. As this is also a comment other hosts will just ignore these commands. The most common response is simply:

**ok**

When the machine boots up it sends the string

**start**

once to the host before sending anything else. This should not be replaced or augmented by version numbers and the like. M115 (see above) requests those.

All this means that every line sent by RepRap to the host computer except the start line has a two-character prefix (one of **ok**, **rs**, **!!** or **//**). The machine should never send a line without such a prefix.

**Exceptions**:

RepRapFirmware responds to some commands with a reply string in JSON format, terminated by a newline. This allows later firmware revisions to include additional information without confusing clients (e.g. PanelDue) that do not expect it, and to make responses self-describing so that the client will not be confused if responses are delayed or lost. The commands affected are:

- M20 S2
- M36
- M408 (RRF 3.6 and earlier)
- M409

## Slicer Start and End GCodes

Slicers will optionally add GCode scripts to the beginning and end of their output file to perform specified actions before and/or after a print, such as Z-probing the build area, heating/cooling the bed and hot end, performing an ooze-free "nozzle wipe" start-up routine, switching system power on/off, and even "ejecting" parts. For general information and examples (not specific to RepRapFirmware) there is more info on the <a href="https://reprap.org/wiki/Start_GCode_routines" class="is-external-link" target="_blank" rel="noreferrer">Start GCode routines</a> and <a href="https://reprap.org/wiki/End_GCode_routines" class="is-external-link" target="_blank" rel="noreferrer">End GCode routines</a> pages.

