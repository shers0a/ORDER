using Microsoft.AspNetCore.Http.HttpResults;

namespace Order.Api.Common;

/// <summary>
/// Collects validation errors as codes (field → "username_taken"), not sentences:
/// the web app translates the codes into English or Romanian.
/// </summary>
public class Errors
{
    private readonly Dictionary<string, string[]> _errors = [];

    public bool Any => _errors.Count > 0;

    public Errors Add(string field, string code)
    {
        _errors[field] = [.. _errors.GetValueOrDefault(field, []), code];
        return this;
    }

    public Errors When(bool failed, string field, string code) => failed ? Add(field, code) : this;

    public ValidationProblem Problem() => TypedResults.ValidationProblem(_errors);

    public static ValidationProblem Single(string field, string code) => new Errors().Add(field, code).Problem();
}
