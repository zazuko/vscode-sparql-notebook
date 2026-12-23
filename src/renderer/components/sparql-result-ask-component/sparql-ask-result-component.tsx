import { SparqlResultJson } from '../../model/sparql-result-json.model';


interface SparqlAskResultComponentProps {
    sparqlAsResult: SparqlResultJson;
}

 
export const SparqlAskResultComponent: React.FC<SparqlAskResultComponentProps> = ({ sparqlAsResult }) => {
    return (
        <table>
            <tr>
                <td>{sparqlAsResult.boolean ? '✅ yes' : '❌ no'}</td>
            </tr>
        </table>
    );
};

