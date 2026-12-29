//! Run the same hand-reviewed synthetic corpus as the TypeScript/Wasm consumer.
use quantum_core::proposal::Proposal;
use quantum_core::recommendation::recommend_payment;
use quantum_core::review::review_payment;
use serde_json::{Value, from_value, json, to_value};

fn corpus() -> Value {
    serde_json::from_str(include_str!("../../../tests/compatibility/privacy.json")).unwrap()
}

fn plan(row: &Value) -> Proposal {
    from_value(row["plan"].clone()).unwrap()
}

fn remove_message(value: &mut Value) {
    let message = value.as_object_mut().unwrap().remove("message").unwrap();
    assert!(!message.as_str().unwrap().trim().is_empty());
}

#[test]
fn public_reviews_match_the_shared_privacy_vectors() {
    let data = corpus();
    let cases = data["reviews"].as_object().unwrap();
    assert!(cases.len() >= 12);
    for (name, case) in cases {
        let mut actual = to_value(review_payment(&plan(case)).unwrap()).unwrap();
        for notice in actual["notices"].as_array_mut().unwrap() {
            remove_message(notice);
        }
        let expected = json!({"assessment": case["assessment"], "notices": case["notices"]});
        assert_eq!(actual, expected, "review {name}");
    }
}

#[test]
fn public_rankings_match_the_shared_privacy_vectors() {
    let data = corpus();
    let cases = data["rankings"].as_object().unwrap();
    assert!(cases.len() >= 8);
    for (name, case) in cases {
        let rows: Vec<_> = case["plans"]
            .as_array()
            .unwrap()
            .iter()
            .map(|id| &data["reviews"][id.as_str().unwrap()])
            .collect();
        let candidates: Vec<_> = rows.iter().map(|row| plan(row)).collect();
        let mut actual = to_value(recommend_payment(&candidates).unwrap()).unwrap();
        remove_message(&mut actual);
        let mut expected = case["expected"].clone();
        expected["assessments"] = rows.iter().map(|row| row["assessment"].clone()).collect();
        assert_eq!(actual, expected, "ranking {name}");
    }
}
