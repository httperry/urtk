use std::path::Path;
use std::process::Stdio;
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use tokio::process::Command;

use crate::git::validate_rel_path;
use crate::models::{BomItem, BomParseResponse, DrcReport, DrcViolation};

const MAX_BOM_ROWS: usize = 5000;
static TMP_COUNTER: AtomicU64 = AtomicU64::new(0);

/// Parses a simple CSV BOM into structured line items and computes total cost delta.
pub fn parse_bom_csv(csv: &str, declared_total: Option<f64>) -> BomParseResponse {
    let mut lines = csv.lines().filter(|l| !l.trim().is_empty());
    let Some(header_line) = lines.next() else {
        return BomParseResponse {
            items: Vec::new(),
            computed_total: 0.0,
            declared_total,
            delta: declared_total.map(|d| -d),
        };
    };

    let headers: Vec<String> = split_csv_line(header_line)
        .into_iter()
        .map(|h| h.trim().to_ascii_lowercase())
        .collect();

    let col = |names: &[&str]| -> Option<usize> {
        headers.iter().position(|h| names.iter().any(|n| h == n || h.contains(n)))
    };

    let c_ref = col(&["ref", "designator"]);
    let c_part = col(&["part", "mpn", "name", "component", "value"]);
    let c_desc = col(&["description", "desc"]);
    let c_qty = col(&["qty", "quantity"]);
    let c_price = col(&["unit_price", "unit", "price", "cost"]);
    let c_sup = col(&["supplier", "vendor", "source"]);
    let c_url = col(&["url", "link"]);

    let mut items = Vec::new();
    let mut computed_total = 0.0;

    for line in lines.take(MAX_BOM_ROWS) {
        let cols = split_csv_line(line);
        let get = |idx: Option<usize>| -> Option<String> {
            let v = cols.get(idx?)?.trim();
            if v.is_empty() { None } else { Some(v.to_string()) }
        };

        let part = get(c_part)
            .or_else(|| cols.first().map(|s| s.trim().to_string()))
            .unwrap_or_default();
        if part.is_empty() {
            continue;
        }

        let quantity = get(c_qty)
            .and_then(|q| q.parse::<u32>().ok())
            .unwrap_or(1);
        let unit_price = get(c_price).and_then(|p| {
            let cleaned = p.trim_start_matches('$').replace(',', "");
            cleaned.parse::<f64>().ok()
        });

        if let Some(price) = unit_price {
            computed_total += price * f64::from(quantity);
        }

        items.push(BomItem {
            reference: get(c_ref),
            part,
            description: get(c_desc),
            quantity,
            unit_price,
            supplier: get(c_sup),
            url: get(c_url),
            verified: Some(false),
        });
    }

    computed_total = (computed_total * 100.0).round() / 100.0;
    let delta = declared_total.map(|d| ((computed_total - d) * 100.0).round() / 100.0);

    BomParseResponse {
        items,
        computed_total,
        declared_total,
        delta,
    }
}

fn split_csv_line(line: &str) -> Vec<String> {
    let mut out = Vec::new();
    let mut cur = String::new();
    let mut in_quotes = false;
    let mut chars = line.chars().peekable();
    while let Some(ch) = chars.next() {
        match ch {
            '"' => {
                if in_quotes && chars.peek() == Some(&'"') {
                    cur.push('"');
                    let _ = chars.next();
                } else {
                    in_quotes = !in_quotes;
                }
            }
            ',' if !in_quotes => {
                out.push(std::mem::take(&mut cur));
            }
            _ => cur.push(ch),
        }
    }
    out.push(cur);
    out
}

pub async fn run_kicad_check(
    repo_dir: &Path,
    commit_sha: &str,
    file_path: &str,
    check: &str,
) -> DrcReport {
    if let Err(err) = validate_rel_path(file_path) {
        return DrcReport {
            tool: "kicad-cli".into(),
            status: "error".into(),
            passed: false,
            errors: 0,
            warnings: 0,
            violations: Vec::new(),
            message: Some(err),
        };
    }

    let lower_path = file_path.to_ascii_lowercase();
    let expected_ext = if check == "erc" { ".kicad_sch" } else { ".kicad_pcb" };
    if !lower_path.ends_with(".kicad_pcb") && !lower_path.ends_with(".kicad_sch") {
        return DrcReport {
            tool: "kicad-cli".into(),
            status: "error".into(),
            passed: false,
            errors: 0,
            warnings: 0,
            violations: Vec::new(),
            message: Some("Only .kicad_pcb and .kicad_sch files are supported for KiCad checks".into()),
        };
    }
    let ext = if lower_path.ends_with(".kicad_sch") {
        ".kicad_sch"
    } else if lower_path.ends_with(".kicad_pcb") {
        ".kicad_pcb"
    } else {
        expected_ext
    };

    let subcmd = match check {
        "erc" => "sch",
        _ => "pcb",
    };
    let action = match check {
        "erc" => "erc",
        _ => "drc",
    };

    // Check if kicad-cli is present on this host
    let probe = Command::new("kicad-cli")
        .arg("--version")
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .status()
        .await;
    if probe.is_err() {
        return DrcReport {
            tool: "kicad-cli".into(),
            status: "skipped".into(),
            passed: true,
            errors: 0,
            warnings: 0,
            violations: Vec::new(),
            message: Some("kicad-cli is not installed on this host; install KiCad in the Orchard worker image to enable automated DRC/ERC.".into()),
        };
    }

    let nonce = TMP_COUNTER.fetch_add(1, Ordering::Relaxed);
    let nanos = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_nanos())
        .unwrap_or(0);
    let tmp_dir = std::env::temp_dir().join(format!(
        "urtk-kicad-{}-{}-{nanos}-{nonce}",
        std::process::id(),
        &commit_sha[..commit_sha.len().min(8)]
    ));
    if tokio::fs::create_dir(&tmp_dir).await.is_err() {
        return DrcReport {
            tool: "kicad-cli".into(),
            status: "error".into(),
            passed: false,
            errors: 0,
            warnings: 0,
            violations: Vec::new(),
            message: Some("Failed to allocate temporary workspace for KiCad check".into()),
        };
    }
    let input_path = tmp_dir.join(format!("input{ext}"));
    let report_path = tmp_dir.join("report.json");

    let blob = crate::git::read_blob(repo_dir, commit_sha, file_path).await;
    let Ok(contents) = blob else {
        let _ = tokio::fs::remove_dir_all(&tmp_dir).await;
        return DrcReport {
            tool: "kicad-cli".into(),
            status: "error".into(),
            passed: false,
            errors: 0,
            warnings: 0,
            violations: Vec::new(),
            message: Some("Could not read KiCad file at requested commit".into()),
        };
    };

    if tokio::fs::write(&input_path, contents).await.is_err() {
        let _ = tokio::fs::remove_dir_all(&tmp_dir).await;
        return DrcReport {
            tool: "kicad-cli".into(),
            status: "error".into(),
            passed: false,
            errors: 0,
            warnings: 0,
            violations: Vec::new(),
            message: Some("Failed to stage KiCad file for check".into()),
        };
    }

    let res = tokio::time::timeout(
        Duration::from_secs(60),
        Command::new("kicad-cli")
            .args([subcmd, action, "--format", "json", "--output"])
            .arg(&report_path)
            .arg(&input_path)
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .output(),
    )
    .await;

    let report_bytes = tokio::fs::read(&report_path).await.ok();
    let _ = tokio::fs::remove_dir_all(&tmp_dir).await;

    if res.is_err() {
        return DrcReport {
            tool: "kicad-cli".into(),
            status: "error".into(),
            passed: false,
            errors: 0,
            warnings: 0,
            violations: Vec::new(),
            message: Some("kicad-cli timed out".into()),
        };
    }

    let Some(bytes) = report_bytes else {
        return DrcReport {
            tool: "kicad-cli".into(),
            status: "error".into(),
            passed: false,
            errors: 0,
            warnings: 0,
            violations: Vec::new(),
            message: Some("kicad-cli did not produce a JSON report".into()),
        };
    };

    let parsed: serde_json::Value = serde_json::from_slice(&bytes).unwrap_or_default();
    let mut violations = Vec::new();
    let mut errors = 0usize;
    let mut warnings = 0usize;

    if let Some(arr) = parsed.get("violations").and_then(|v| v.as_array()) {
        for v in arr {
            let sev = v.get("severity").and_then(|s| s.as_str()).unwrap_or("warning");
            if sev == "error" {
                errors += 1;
            } else {
                warnings += 1;
            }
            violations.push(DrcViolation {
                severity: sev.to_string(),
                code: v.get("type").and_then(|s| s.as_str()).unwrap_or("violation").to_string(),
                message: v.get("description").and_then(|s| s.as_str()).unwrap_or("").to_string(),
                location: None,
            });
        }
    }

    let status = if errors > 0 {
        "fail"
    } else if warnings > 0 {
        "warn"
    } else {
        "pass"
    };

    DrcReport {
        tool: "kicad-cli".into(),
        status: status.into(),
        passed: errors == 0 && warnings == 0,
        errors,
        warnings,
        violations,
        message: None,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_bom_and_computes_delta() {
        let csv = "ref,part,qty,unit_price,supplier\nU1,RP2040,1,$0.80,LCSC\nSW1,Switch,12,0.50,Keychron\n";
        let res = parse_bom_csv(csv, Some(6.50));
        assert_eq!(res.items.len(), 2);
        assert_eq!(res.computed_total, 6.8);
        assert_eq!(res.delta, Some(0.3));
    }
}
