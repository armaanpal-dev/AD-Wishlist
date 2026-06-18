const fs = require('fs');

const raw = `b6f98b06be3042ebac181ae2fb76e5f2160009573d4f6b370e8f8a06be026903:{"__metadata":{"version":0.1},"root":{"steps":[{"step_id":"01KVAGHST1GKJ5SDGKBXD3A1ZV","step_position":[0,0],"config_field_values":[],"task_id":"019ed48e-b689-7c83-8ef4-3c3a2694bed1","task_version":"1.0","task_type":"TRIGGER","description":null,"note":null,"name":null},{"step_id":"01KVAGJHGH7FSP6KKEW4MBN7RZ","step_position":[0,180],"config_field_values":[{"config_field_id":"abandonment_id","value":"{\\"value\\":\\"\\",\\"default_value\\":\\"\\"}"},{"config_field_id":"customer_id","value":"{\\"value\\":\\"\\",\\"default_value\\":\\"customer.id\\"}"},{"config_field_id":"marketing_activity_id","value":"gid://shopify/MarketingActivity/157718577211"}],"task_id":"d077fa62-a75a-45b3-bfa9-835c45f6f2f0","task_version":"1.0","task_type":"ACTION","description":null,"note":null,"name":null}],"links":[{"from_step_id":"01KVAGHST1GKJ5SDGKBXD3A1ZV","from_port_id":"output","to_step_id":"01KVAGJHGH7FSP6KKEW4MBN7RZ","to_port_id":"input"}],"patched_fields":[],"variables":[],"note":null,"vertical_layout_enabled":true,"workflow_name":"Wishlist Price Drop Automated"}}`;

const [hash, jsonStr] = raw.split(/:(.+)/);
const flowData = JSON.parse(jsonStr);

// Remove marketing_activity_id from the action
const actionStep = flowData.root.steps.find(s => s.task_type === "ACTION");
if (actionStep) {
  actionStep.config_field_values = actionStep.config_field_values.filter(f => f.config_field_id !== "marketing_activity_id");
}

const finalStr = hash + ':' + JSON.stringify(flowData);
fs.writeFileSync('d:/sahjad/wishlist-growth-1/extensions/wishlist-price-drop-template/template.flow', finalStr);
console.log('Done!');
