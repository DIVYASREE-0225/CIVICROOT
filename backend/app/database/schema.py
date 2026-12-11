SCHEMA_CONSTRAINTS = [
    "CREATE CONSTRAINT complaint_id IF NOT EXISTS FOR (c:Complaint) REQUIRE c.id IS UNIQUE",
    "CREATE CONSTRAINT location_id IF NOT EXISTS FOR (l:Location) REQUIRE l.id IS UNIQUE",
    "CREATE CONSTRAINT neighbourhood_id IF NOT EXISTS FOR (n:Neighbourhood) REQUIRE n.id IS UNIQUE",
    "CREATE CONSTRAINT asset_id IF NOT EXISTS FOR (a:PublicAsset) REQUIRE a.id IS UNIQUE",
    "CREATE CONSTRAINT infra_id IF NOT EXISTS FOR (i:Infrastructure) REQUIRE i.id IS UNIQUE",
    "CREATE CONSTRAINT repair_id IF NOT EXISTS FOR (r:RepairRecord) REQUIRE r.id IS UNIQUE",
    "CREATE CONSTRAINT contractor_id IF NOT EXISTS FOR (k:Contractor) REQUIRE k.id IS UNIQUE",
    "CREATE CONSTRAINT department_id IF NOT EXISTS FOR (d:Department) REQUIRE d.id IS UNIQUE",
    "CREATE CONSTRAINT workorder_id IF NOT EXISTS FOR (w:WorkOrder) REQUIRE w.id IS UNIQUE",
    "CREATE CONSTRAINT investigation_id IF NOT EXISTS FOR (inv:Investigation) REQUIRE inv.id IS UNIQUE",
]

SCHEMA_INDEXES = [
    "CREATE INDEX complaint_category IF NOT EXISTS FOR (c:Complaint) ON (c.category)",
    "CREATE INDEX complaint_status IF NOT EXISTS FOR (c:Complaint) ON (c.status)",
    "CREATE INDEX complaint_neighbourhood IF NOT EXISTS FOR (c:Complaint) ON (c.neighbourhood)",
    "CREATE INDEX asset_type IF NOT EXISTS FOR (a:PublicAsset) ON (a.infrastructure_type)",
    "CREATE INDEX workorder_status IF NOT EXISTS FOR (w:WorkOrder) ON (w.status)",
]
