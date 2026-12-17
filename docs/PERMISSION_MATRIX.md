# RBAC Permission Matrix

## Roles

- **Admin (`admin` / `super_admin`)**: Organization-wide access across all 35 granular permissions.
- **Employee (`employee`)**: Scoped to assigned records only (`DEFAULT_EMPLOYEE_PERMISSIONS`), with financial/admin permissions **denied by default** unless explicitly granted by an administrator via `PUT /api/v1/employees/:id/permissions`.
- **Student Upload Portal (`student_portal`)**: Unauthenticated external access restricted strictly by a hashed, expiring, revocable token (`document_upload_tokens`) scoped to one student, allowed document categories, and `max_uploads`.

---

## Granular Permission Matrix

| Permission Code        | Module        | Admin | Employee (Default) | Employee (Explicit Grant) | Student Portal Token |
| :--------------------- | :------------ | :---: | :----------------: | :-----------------------: | :------------------: |
| `dashboard.view`       | Dashboard     | Allow |   Assigned Only    |       Assigned Only       |         Deny         |
| `employees.create`     | Employees     | Allow |        Deny        |        Admin-only         |         Deny         |
| `employees.read`       | Employees     | Allow |        Deny        |         Optional          |         Deny         |
| `employees.update`     | Employees     | Allow |        Deny        |        Admin-only         |         Deny         |
| `employees.delete`     | Employees     | Allow |        Deny        |        Admin-only         |         Deny         |
| `students.create`      | Students      | Allow |       Allow        |           Allow           |         Deny         |
| `students.read`        | Students      | Allow |   Assigned Only    |       Assigned Only       | Minimal name/intake  |
| `students.update`      | Students      | Allow |   Assigned Only    |       Assigned Only       |         Deny         |
| `students.delete`      | Students      | Allow |        Deny        |         Optional          |         Deny         |
| `students.assign`      | Students      | Allow |        Deny        |         Optional          |         Deny         |
| `applications.create`  | Applications  | Allow |   Assigned Only    |       Assigned Only       |         Deny         |
| `applications.read`    | Applications  | Allow |   Assigned Only    |       Assigned Only       |         Deny         |
| `applications.update`  | Applications  | Allow |   Assigned Only    |       Assigned Only       |         Deny         |
| `applications.delete`  | Applications  | Allow |        Deny        |         Optional          |         Deny         |
| `documents.upload`     | Documents     | Allow |   Assigned Only    |       Assigned Only       |  Scoped Token Only   |
| `documents.read`       | Documents     | Allow |   Assigned Only    |       Assigned Only       |  Scoped Token Only   |
| `documents.verify`     | Documents     | Allow |   Assigned Only    |       Assigned Only       |         Deny         |
| `documents.reject`     | Documents     | Allow |   Assigned Only    |       Assigned Only       |         Deny         |
| `documents.delete`     | Documents     | Allow |        Deny        |         Optional          |         Deny         |
| `universities.read`    | Universities  | Allow |       Allow        |           Allow           |         Deny         |
| `universities.manage`  | Universities  | Allow |        Deny        |         Optional          |         Deny         |
| `eligibility.evaluate` | Eligibility   | Allow |   Assigned Only    |       Assigned Only       |         Deny         |
| `payments.create`      | Payments      | Allow |        Deny        |       Assigned Only       |         Deny         |
| `payments.read`        | Payments      | Allow |        Deny        |       Assigned Only       |         Deny         |
| `payments.update`      | Payments      | Allow |        Deny        |       Assigned Only       |         Deny         |
| `payments.delete`      | Payments      | Allow |        Deny        |         Optional          |         Deny         |
| `leads.create`         | Leads         | Allow |       Allow        |           Allow           |         Deny         |
| `leads.read`           | Leads         | Allow |   Assigned Only    |       Assigned Only       |         Deny         |
| `leads.update`         | Leads         | Allow |   Assigned Only    |       Assigned Only       |         Deny         |
| `leads.delete`         | Leads         | Allow |        Deny        |         Optional          |         Deny         |
| `reports.view`         | Reports       | Allow |        Deny        |        Admin-only         |         Deny         |
| `reports.export`       | Reports       | Allow |        Deny        |        Admin-only         |         Deny         |
| `audit.read`           | Audit         | Allow |        Deny        |        Admin-only         |         Deny         |
| `settings.manage`      | Settings      | Allow |        Deny        |        Admin-only         |         Deny         |
| `upload_tokens.manage` | Upload Tokens | Allow |   Assigned Only    |       Assigned Only       |         Deny         |
