package main

import "strings"

// Machine describes one machine on the floor. The plant is fictional: names, speeds and
// fault codes are invented for the demo.
type Machine struct {
	ID         string  `json:"id"`
	Name       string  `json:"name"`
	Kind       string  `json:"kind"`
	Line       string  `json:"line"`
	RatedSpeed float64 `json:"ratedSpeed"`
	Unit       string  `json:"unit"`
}

type template struct{ code, message string }

const (
	severityInfo    = "info"
	severityWarning = "warning"
	severityFault   = "fault"
)

var severities = []string{severityInfo, severityWarning, severityFault}

var templates = map[string][]template{
	severityInfo: {
		{"JOB-START", "Job started"},
		{"JOB-END", "Job finished, counter reset"},
		{"SETUP", "Setup started for next job"},
		{"RESUME", "Machine back to running"},
		{"STOP-OP", "Stopped by operator"},
	},
	severityWarning: {
		{"VIB-HIGH", "Vibration above normal band"},
		{"TEMP-HIGH", "Drive temperature rising"},
		{"GLUE-LOW", "Glue tank below 15%"},
		{"FEED-SLOW", "Feeder slower than upstream machine"},
		{"INK-VISC", "Ink viscosity outside target"},
	},
	severityFault: {
		{"JAM-01", "Sheet jam at infeed"},
		{"GRD-OPEN", "Safety guard opened while running"},
		{"DRV-OT", "Main drive over temperature"},
		{"REG-LOST", "Print registration lost"},
		{"SRV-ERR", "Servo axis following error"},
	},
}

func newPlant() []Machine {
	kinds := []struct {
		prefix, kind string
		speed        float64
		unit         string
	}{
		{"FP", "Flexo press", 11000, "sheets/h"},
		{"DC", "Die cutter", 9000, "sheets/h"},
		{"ST", "Stripper", 8500, "sheets/h"},
		{"FG", "Folder gluer", 60000, "boxes/h"},
		{"IN", "Inspection", 58000, "boxes/h"},
		{"PK", "Case packer", 1400, "cases/h"},
	}
	var plant []Machine
	for i, line := range []string{"Line A", "Line B", "Line C", "Line D"} {
		n := string(rune('1' + i))
		for _, k := range kinds {
			plant = append(plant, Machine{
				ID: strings.ToLower(k.prefix) + "-" + n, Name: k.prefix + "-" + n,
				Kind: k.kind, Line: line, RatedSpeed: k.speed, Unit: k.unit,
			})
		}
	}
	return plant
}
